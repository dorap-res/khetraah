use axum::{
    body::{to_bytes, Body, Bytes, HttpBody},
    extract::State,
    http::{
        header::{HeaderName, HeaderValue, CONTENT_TYPE},
        Method, Request, StatusCode,
    },
    middleware::Next,
    response::Response,
};
use std::{
    collections::{HashMap, VecDeque},
    sync::{Arc, Mutex},
    time::{Duration, Instant},
};

use crate::AppState;

pub const IDEMPOTENCY_KEY_HEADER: &str = "idempotency-key";
pub const IDEMPOTENT_REPLAYED_HEADER: &str = "x-idempotent-replayed";
pub const DEFAULT_MAX_ENTRIES: usize = 1024;
pub const DEFAULT_TTL: Duration = Duration::from_secs(300);
const MAX_CACHED_BODY_BYTES: usize = 1024 * 1024; // 1 MiB
const MAX_KEY_LENGTH: usize = 256;

#[derive(Debug, Clone, PartialEq, Eq, Hash)]
struct CacheKey {
    method: Method,
    uri: String,
    key: String,
}

#[derive(Debug, Clone)]
struct CachedResponse {
    status: StatusCode,
    content_type: Option<HeaderValue>,
    body: Bytes,
    inserted_at: Instant,
}

struct IdempotencyCacheInner {
    entries: HashMap<CacheKey, CachedResponse>,
    order: VecDeque<CacheKey>,
    max_entries: usize,
    ttl: Duration,
}

impl IdempotencyCacheInner {
    fn new(max_entries: usize, ttl: Duration) -> Self {
        Self {
            entries: HashMap::new(),
            order: VecDeque::new(),
            max_entries: max_entries.max(1),
            ttl,
        }
    }

    fn prune_expired(&mut self, now: Instant) {
        while let Some(front) = self.order.front() {
            let is_expired = self
                .entries
                .get(front)
                .map(|entry| now.duration_since(entry.inserted_at) >= self.ttl)
                .unwrap_or(true);
            if is_expired {
                if let Some(key) = self.order.pop_front() {
                    self.entries.remove(&key);
                }
            } else {
                break;
            }
        }
    }

    fn get(&mut self, key: &CacheKey, now: Instant) -> Option<CachedResponse> {
        self.prune_expired(now);
        let entry = self.entries.get(key)?;
        if now.duration_since(entry.inserted_at) >= self.ttl {
            self.entries.remove(key);
            return None;
        }
        Some(entry.clone())
    }

    fn insert(&mut self, key: CacheKey, response: CachedResponse, now: Instant) {
        self.prune_expired(now);
        if let Some(existing) = self.entries.get_mut(&key) {
            *existing = response;
            return;
        }
        while self.entries.len() >= self.max_entries {
            if let Some(oldest) = self.order.pop_front() {
                self.entries.remove(&oldest);
            } else {
                break;
            }
        }
        self.order.push_back(key.clone());
        self.entries.insert(key, response);
    }

    #[cfg(test)]
    fn len(&self) -> usize {
        self.entries.len()
    }
}

/// Bounded TTL in-memory cache for deduplicating retried POST and PUT requests
/// carrying an `Idempotency-Key` header.
#[derive(Clone)]
pub struct IdempotencyStore {
    inner: Arc<Mutex<IdempotencyCacheInner>>,
}

impl Default for IdempotencyStore {
    fn default() -> Self {
        Self::new(DEFAULT_MAX_ENTRIES, DEFAULT_TTL)
    }
}

impl IdempotencyStore {
    pub fn new(max_entries: usize, ttl: Duration) -> Self {
        Self {
            inner: Arc::new(Mutex::new(IdempotencyCacheInner::new(max_entries, ttl))),
        }
    }

    fn lookup(&self, key: &CacheKey) -> Option<CachedResponse> {
        let now = Instant::now();
        let mut guard = self.inner.lock().unwrap();
        guard.get(key, now)
    }

    fn store(&self, key: CacheKey, response: CachedResponse) {
        let now = Instant::now();
        let mut guard = self.inner.lock().unwrap();
        guard.insert(key, response, now);
    }

    #[cfg(test)]
    fn len(&self) -> usize {
        let guard = self.inner.lock().unwrap();
        guard.len()
    }
}

fn build_response(cached: &CachedResponse, replayed: bool) -> Response {
    let mut builder = Response::builder().status(cached.status);
    if let Some(content_type) = &cached.content_type {
        builder = builder.header(CONTENT_TYPE, content_type.clone());
    }
    if replayed {
        builder = builder.header(
            HeaderName::from_static(IDEMPOTENT_REPLAYED_HEADER),
            HeaderValue::from_static("true"),
        );
    }
    builder
        .body(Body::from(cached.body.clone()))
        .unwrap_or_else(|_| Response::new(Body::empty()))
}

pub async fn idempotency_middleware(
    State(state): State<AppState>,
    req: Request<Body>,
    next: Next,
) -> Response {
    let method = req.method().clone();
    if method != Method::POST && method != Method::PUT {
        return next.run(req).await;
    }

    let idempotency_key = req
        .headers()
        .get(IDEMPOTENCY_KEY_HEADER)
        .and_then(|v| v.to_str().ok())
        .map(str::trim)
        .filter(|v| !v.is_empty() && v.len() <= MAX_KEY_LENGTH)
        .map(ToOwned::to_owned);

    let Some(key) = idempotency_key else {
        return next.run(req).await;
    };

    // Authentication responses set or clear cookies and must never be replayed.
    if req.uri().path().starts_with("/api/v1/auth/") {
        return next.run(req).await;
    }
    let identity = crate::auth::extract_verified_session(req.headers(), chrono::Utc::now());
    let Some(session) = identity else {
        return next.run(req).await;
    };
    let key = format!("{:?}:{}:{}", session.role, session.actor_id, key);
    let cache_key = CacheKey {
        method,
        uri: req.uri().to_string(),
        key,
    };

    if let Some(cached) = state.idempotency.lookup(&cache_key) {
        return build_response(&cached, true);
    }

    let response = next.run(req).await;
    // Leave large and streaming responses intact rather than consuming them.
    let size = response.body().size_hint().upper();
    if !matches!(size, Some(n) if n <= MAX_CACHED_BODY_BYTES as u64) {
        return response;
    }
    let status = response.status();
    let content_type = response.headers().get(CONTENT_TYPE).cloned();
    let (parts, body) = response.into_parts();

    let Ok(bytes) = to_bytes(body, MAX_CACHED_BODY_BYTES).await else {
        return Response::from_parts(parts, Body::empty());
    };

    // Only cache deterministic responses (< 500) so transient server errors remain retryable.
    if !status.is_server_error() {
        let cached = CachedResponse {
            status,
            content_type,
            body: bytes.clone(),
            inserted_at: Instant::now(),
        };
        state.idempotency.store(cache_key, cached);
    }

    Response::from_parts(parts, Body::from(bytes))
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::thread;

    #[test]
    fn bounded_cache_evicts_oldest_entry() {
        let store = IdempotencyStore::new(2, Duration::from_secs(60));
        let k1 = CacheKey {
            method: Method::POST,
            uri: "/api/v1/consents".to_string(),
            key: "key-1".to_string(),
        };
        let k2 = CacheKey {
            method: Method::POST,
            uri: "/api/v1/consents".to_string(),
            key: "key-2".to_string(),
        };
        let k3 = CacheKey {
            method: Method::POST,
            uri: "/api/v1/consents".to_string(),
            key: "key-3".to_string(),
        };
        let resp = CachedResponse {
            status: StatusCode::CREATED,
            content_type: Some(HeaderValue::from_static("application/json")),
            body: Bytes::from_static(b"{\"ok\":true}"),
            inserted_at: Instant::now(),
        };

        store.store(k1.clone(), resp.clone());
        store.store(k2.clone(), resp.clone());
        assert_eq!(store.len(), 2);

        store.store(k3.clone(), resp);
        assert_eq!(store.len(), 2);
        assert!(store.lookup(&k1).is_none());
        assert!(store.lookup(&k2).is_some());
        assert!(store.lookup(&k3).is_some());
    }

    #[test]
    fn expired_entries_are_pruned_after_ttl() {
        let store = IdempotencyStore::new(8, Duration::from_millis(20));
        let key = CacheKey {
            method: Method::POST,
            uri: "/api/v1/labour/grievances".to_string(),
            key: "ttl-key".to_string(),
        };
        let resp = CachedResponse {
            status: StatusCode::CREATED,
            content_type: Some(HeaderValue::from_static("application/json")),
            body: Bytes::from_static(b"{\"id\":1}"),
            inserted_at: Instant::now(),
        };

        store.store(key.clone(), resp);
        assert!(store.lookup(&key).is_some());

        thread::sleep(Duration::from_millis(30));
        assert!(store.lookup(&key).is_none());
        assert_eq!(store.len(), 0);
    }
}
