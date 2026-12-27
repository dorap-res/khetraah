use axum::{
    extract::FromRequestParts,
    http::{header, request::Parts, HeaderMap, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use chrono::{DateTime, Duration, Utc};
use khetraah_contracts::{ProblemDetails, SessionIdentity, SessionRole};
use serde::{Deserialize, Serialize};

pub const SESSION_COOKIE_NAME: &str = "khetraah_session";
pub const SESSION_TTL_SECONDS: i64 = 8 * 60 * 60;
const DEV_FALLBACK_SECRET: &str = "khetraah-pilot-dev-session-secret-change-me";

#[derive(Debug, Clone, Serialize, Deserialize)]
struct SessionTokenPayload {
    actor_id: String,
    display_name: String,
    location: String,
    role: SessionRole,
    exp: i64,
}

pub struct AuthRejection {
    pub status: StatusCode,
    pub problem: Box<ProblemDetails>,
}

impl AuthRejection {
    pub fn unauthorized(detail: impl Into<String>) -> Self {
        Self {
            status: StatusCode::UNAUTHORIZED,
            problem: Box::new(ProblemDetails::new(
                401,
                "UNAUTHENTICATED",
                "Authentication required",
                detail,
                Some("SIGN_IN_AT_START".to_string()),
            )),
        }
    }

    pub fn forbidden(detail: impl Into<String>) -> Self {
        Self {
            status: StatusCode::FORBIDDEN,
            problem: Box::new(ProblemDetails::new(
                403,
                "INSUFFICIENT_ROLE",
                "Forbidden for current role",
                detail,
                Some("USE_AUTHORIZED_ROLE".to_string()),
            )),
        }
    }
}

impl IntoResponse for AuthRejection {
    fn into_response(self) -> Response {
        (self.status, Json(*self.problem)).into_response()
    }
}

/// Verified session for any authenticated role (Farmer or Ops).
#[derive(Debug, Clone)]
pub struct AuthenticatedSession(pub SessionIdentity);

/// Verified session restricted strictly to Operations staff (`SessionRole::Ops`).
#[derive(Debug, Clone)]
pub struct OpsSession(pub SessionIdentity);

impl<S> FromRequestParts<S> for AuthenticatedSession
where
    S: Send + Sync,
{
    type Rejection = AuthRejection;

    async fn from_request_parts(parts: &mut Parts, _state: &S) -> Result<Self, Self::Rejection> {
        let identity = extract_verified_session(&parts.headers, Utc::now()).ok_or_else(|| {
            AuthRejection::unauthorized("A valid signed session cookie is required.")
        })?;
        Ok(AuthenticatedSession(identity))
    }
}

impl<S> FromRequestParts<S> for OpsSession
where
    S: Send + Sync,
{
    type Rejection = AuthRejection;

    async fn from_request_parts(parts: &mut Parts, _state: &S) -> Result<Self, Self::Rejection> {
        let identity = extract_verified_session(&parts.headers, Utc::now())
            .ok_or_else(|| AuthRejection::unauthorized("An operations session is required."))?;
        if identity.role != SessionRole::Ops {
            return Err(AuthRejection::forbidden(
                "Operations role is required to access compliance control plane endpoints.",
            ));
        }
        Ok(OpsSession(identity))
    }
}

pub fn signing_secret() -> String {
    std::env::var("SESSION_SIGNING_SECRET")
        .ok()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| DEV_FALLBACK_SECRET.to_string())
}

pub fn should_set_secure_cookie(headers: &HeaderMap) -> bool {
    if let Ok(val) = std::env::var("SESSION_COOKIE_SECURE") {
        let lower = val.trim().to_ascii_lowercase();
        if lower == "true" || lower == "1" {
            return true;
        }
        if lower == "false" || lower == "0" {
            return false;
        }
    }
    if let Ok(env_name) = std::env::var("APP_ENV") {
        let lower = env_name.trim().to_ascii_lowercase();
        if lower == "production" || lower == "preprod" {
            return true;
        }
    }
    if let Some(proto) = headers
        .get("x-forwarded-proto")
        .and_then(|v| v.to_str().ok())
    {
        if proto.eq_ignore_ascii_case("https") {
            return true;
        }
    }
    false
}

/// Resolves a pilot invite code into a verified identity.
pub fn resolve_pilot_invite_code(code: &str, now: DateTime<Utc>) -> Option<SessionIdentity> {
    let normalized = code.trim().to_ascii_uppercase();
    let expires_at = now + Duration::seconds(SESSION_TTL_SECONDS);

    match normalized.as_str() {
        "KHED-FARMER-01" | "KHED-INVITE-01" => Some(SessionIdentity {
            actor_id: "farmer_pilot_001".to_string(),
            display_name: "Ramesh Patil".to_string(),
            location: "Khed".to_string(),
            role: SessionRole::Farmer,
            expires_at,
        }),
        "KHED-FARMER-02" | "KHED-INVITE-02" => Some(SessionIdentity {
            actor_id: "farmer_pilot_002".to_string(),
            display_name: "Sunita Deshmukh".to_string(),
            location: "Khed".to_string(),
            role: SessionRole::Farmer,
            expires_at,
        }),
        "KHED-OPS-DPO" => Some(SessionIdentity {
            actor_id: "ops_dpo_khed".to_string(),
            display_name: "Anita Kulkarni (DPO)".to_string(),
            location: "Khed FPO Ops".to_string(),
            role: SessionRole::Ops,
            expires_at,
        }),
        "KHED-OPS-ADMIN" => Some(SessionIdentity {
            actor_id: "ops_compliance_admin".to_string(),
            display_name: "Vikram Joshi (Compliance)".to_string(),
            location: "Khed FPO Ops".to_string(),
            role: SessionRole::Ops,
            expires_at,
        }),
        _ => None,
    }
}

pub fn sign_session_token(identity: &SessionIdentity, secret: &str) -> String {
    let payload = SessionTokenPayload {
        actor_id: identity.actor_id.clone(),
        display_name: identity.display_name.clone(),
        location: identity.location.clone(),
        role: identity.role,
        exp: identity.expires_at.timestamp(),
    };
    let payload_json = serde_json::to_vec(&payload).expect("session payload serialization");
    let payload_b64 = base64url_encode(&payload_json);
    let sig = hmac_sha256(secret.as_bytes(), payload_b64.as_bytes());
    let sig_b64 = base64url_encode(&sig);
    format!("{}.{}", payload_b64, sig_b64)
}

pub fn verify_session_token(
    token: &str,
    secret: &str,
    now: DateTime<Utc>,
) -> Option<SessionIdentity> {
    let (payload_b64, sig_b64) = token.split_once('.')?;
    if payload_b64.is_empty() || sig_b64.is_empty() || sig_b64.contains('.') {
        return None;
    }

    let provided_sig = base64url_decode(sig_b64)?;
    let expected_sig = hmac_sha256(secret.as_bytes(), payload_b64.as_bytes());
    if !constant_time_eq(&provided_sig, &expected_sig) {
        return None;
    }

    let payload_bytes = base64url_decode(payload_b64)?;
    let payload: SessionTokenPayload = serde_json::from_slice(&payload_bytes).ok()?;
    let expires_at = DateTime::from_timestamp(payload.exp, 0)?;
    if expires_at <= now {
        return None;
    }

    Some(SessionIdentity {
        actor_id: payload.actor_id,
        display_name: payload.display_name,
        location: payload.location,
        role: payload.role,
        expires_at,
    })
}

pub fn extract_verified_session(
    headers: &HeaderMap,
    now: DateTime<Utc>,
) -> Option<SessionIdentity> {
    let secret = signing_secret();
    for cookie_header in headers.get_all(header::COOKIE) {
        let Ok(raw) = cookie_header.to_str() else {
            continue;
        };
        for pair in raw.split(';') {
            let trimmed = pair.trim();
            if let Some((name, value)) = trimmed.split_once('=') {
                if name.trim() == SESSION_COOKIE_NAME {
                    if let Some(identity) = verify_session_token(value.trim(), &secret, now) {
                        return Some(identity);
                    }
                }
            }
        }
    }
    None
}

pub fn build_session_cookie_header(token: &str, secure: bool) -> String {
    let mut cookie = format!(
        "{}={}; Path=/; HttpOnly; SameSite=Lax; Max-Age={}",
        SESSION_COOKIE_NAME, token, SESSION_TTL_SECONDS
    );
    if secure {
        cookie.push_str("; Secure");
    }
    cookie
}

pub fn build_clear_session_cookie_header(secure: bool) -> String {
    let mut cookie = format!(
        "{}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0",
        SESSION_COOKIE_NAME
    );
    if secure {
        cookie.push_str("; Secure");
    }
    cookie
}

fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (&x, &y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

// --- Pure-Rust Base64URL (no padding) ---

const B64_URL_TABLE: &[u8; 64] =
    b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

fn base64url_encode(input: &[u8]) -> String {
    let mut out = String::with_capacity((input.len() * 4).div_ceil(3));
    let mut i = 0;
    while i + 3 <= input.len() {
        let n = ((input[i] as u32) << 16) | ((input[i + 1] as u32) << 8) | (input[i + 2] as u32);
        out.push(B64_URL_TABLE[((n >> 18) & 0x3f) as usize] as char);
        out.push(B64_URL_TABLE[((n >> 12) & 0x3f) as usize] as char);
        out.push(B64_URL_TABLE[((n >> 6) & 0x3f) as usize] as char);
        out.push(B64_URL_TABLE[(n & 0x3f) as usize] as char);
        i += 3;
    }
    let rem = input.len() - i;
    if rem == 1 {
        let n = (input[i] as u32) << 16;
        out.push(B64_URL_TABLE[((n >> 18) & 0x3f) as usize] as char);
        out.push(B64_URL_TABLE[((n >> 12) & 0x3f) as usize] as char);
    } else if rem == 2 {
        let n = ((input[i] as u32) << 16) | ((input[i + 1] as u32) << 8);
        out.push(B64_URL_TABLE[((n >> 18) & 0x3f) as usize] as char);
        out.push(B64_URL_TABLE[((n >> 12) & 0x3f) as usize] as char);
        out.push(B64_URL_TABLE[((n >> 6) & 0x3f) as usize] as char);
    }
    out
}

fn b64_val(b: u8) -> Option<u32> {
    match b {
        b'A'..=b'Z' => Some((b - b'A') as u32),
        b'a'..=b'z' => Some((b - b'a' + 26) as u32),
        b'0'..=b'9' => Some((b - b'0' + 52) as u32),
        b'-' => Some(62),
        b'_' => Some(63),
        _ => None,
    }
}

fn base64url_decode(input: &str) -> Option<Vec<u8>> {
    let bytes = input.as_bytes();
    if bytes.len() % 4 == 1 {
        return None;
    }
    let mut out = Vec::with_capacity((bytes.len() * 3) / 4);
    let mut i = 0;
    while i + 4 <= bytes.len() {
        let n = (b64_val(bytes[i])? << 18)
            | (b64_val(bytes[i + 1])? << 12)
            | (b64_val(bytes[i + 2])? << 6)
            | b64_val(bytes[i + 3])?;
        out.push(((n >> 16) & 0xff) as u8);
        out.push(((n >> 8) & 0xff) as u8);
        out.push((n & 0xff) as u8);
        i += 4;
    }
    let rem = bytes.len() - i;
    if rem == 2 {
        let n = (b64_val(bytes[i])? << 18) | (b64_val(bytes[i + 1])? << 12);
        out.push(((n >> 16) & 0xff) as u8);
    } else if rem == 3 {
        let n = (b64_val(bytes[i])? << 18)
            | (b64_val(bytes[i + 1])? << 12)
            | (b64_val(bytes[i + 2])? << 6);
        out.push(((n >> 16) & 0xff) as u8);
        out.push(((n >> 8) & 0xff) as u8);
    }
    Some(out)
}

// --- Pure-Rust FIPS 180-4 SHA-256 & RFC 2104 HMAC-SHA256 ---

const SHA256_K: [u32; 64] = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
];

fn sha256(data: &[u8]) -> [u8; 32] {
    let mut h: [u32; 8] = [
        0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab,
        0x5be0cd19,
    ];

    let bit_len = (data.len() as u64).wrapping_mul(8);
    let mut padded = Vec::with_capacity(data.len() + 72);
    padded.extend_from_slice(data);
    padded.push(0x80);
    while (padded.len() % 64) != 56 {
        padded.push(0);
    }
    padded.extend_from_slice(&bit_len.to_be_bytes());

    for chunk in padded.as_chunks::<64>().0 {
        let mut w = [0u32; 64];
        for (i, word) in w.iter_mut().take(16).enumerate() {
            let offset = i * 4;
            *word = u32::from_be_bytes([
                chunk[offset],
                chunk[offset + 1],
                chunk[offset + 2],
                chunk[offset + 3],
            ]);
        }
        for i in 16..64 {
            let s0 = w[i - 15].rotate_right(7) ^ w[i - 15].rotate_right(18) ^ (w[i - 15] >> 3);
            let s1 = w[i - 2].rotate_right(17) ^ w[i - 2].rotate_right(19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16]
                .wrapping_add(s0)
                .wrapping_add(w[i - 7])
                .wrapping_add(s1);
        }

        let [mut a, mut b, mut c, mut d, mut e, mut f, mut g, mut hh] = h;
        for i in 0..64 {
            let s1 = e.rotate_right(6) ^ e.rotate_right(11) ^ e.rotate_right(25);
            let ch = (e & f) ^ ((!e) & g);
            let temp1 = hh
                .wrapping_add(s1)
                .wrapping_add(ch)
                .wrapping_add(SHA256_K[i])
                .wrapping_add(w[i]);
            let s0 = a.rotate_right(2) ^ a.rotate_right(13) ^ a.rotate_right(22);
            let maj = (a & b) ^ (a & c) ^ (b & c);
            let temp2 = s0.wrapping_add(maj);

            hh = g;
            g = f;
            f = e;
            e = d.wrapping_add(temp1);
            d = c;
            c = b;
            b = a;
            a = temp1.wrapping_add(temp2);
        }

        h[0] = h[0].wrapping_add(a);
        h[1] = h[1].wrapping_add(b);
        h[2] = h[2].wrapping_add(c);
        h[3] = h[3].wrapping_add(d);
        h[4] = h[4].wrapping_add(e);
        h[5] = h[5].wrapping_add(f);
        h[6] = h[6].wrapping_add(g);
        h[7] = h[7].wrapping_add(hh);
    }

    let mut out = [0u8; 32];
    for (i, word) in h.iter().enumerate() {
        out[i * 4..(i + 1) * 4].copy_from_slice(&word.to_be_bytes());
    }
    out
}

fn hmac_sha256(key: &[u8], message: &[u8]) -> [u8; 32] {
    let mut key_block = [0u8; 64];
    if key.len() > 64 {
        let hashed = sha256(key);
        key_block[..32].copy_from_slice(&hashed);
    } else {
        key_block[..key.len()].copy_from_slice(key);
    }

    let mut o_key_pad = [0u8; 64];
    let mut i_key_pad = [0u8; 64];
    for i in 0..64 {
        o_key_pad[i] = key_block[i] ^ 0x5c;
        i_key_pad[i] = key_block[i] ^ 0x36;
    }

    let mut inner = Vec::with_capacity(64 + message.len());
    inner.extend_from_slice(&i_key_pad);
    inner.extend_from_slice(message);
    let inner_hash = sha256(&inner);

    let mut outer = Vec::with_capacity(64 + 32);
    outer.extend_from_slice(&o_key_pad);
    outer.extend_from_slice(&inner_hash);
    sha256(&outer)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hmac_sha256_matches_rfc4231_test_case_2() {
        let mac = hmac_sha256(b"Jefe", b"what do ya want for nothing?");
        let hex: String = mac.iter().map(|b| format!("{:02x}", b)).collect();
        assert_eq!(
            hex,
            "5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843"
        );
    }

    #[test]
    fn sign_and_verify_session_token_roundtrip_and_tamper_rejection() {
        let now = Utc::now();
        let identity = resolve_pilot_invite_code("KHED-FARMER-01", now).unwrap();
        let token = sign_session_token(&identity, "test-secret");

        let verified = verify_session_token(&token, "test-secret", now).unwrap();
        assert_eq!(verified.actor_id, "farmer_pilot_001");
        assert_eq!(verified.role, SessionRole::Farmer);

        // Wrong secret rejected
        assert!(verify_session_token(&token, "wrong-secret", now).is_none());

        // Expired token rejected
        let future = now + Duration::seconds(SESSION_TTL_SECONDS + 10);
        assert!(verify_session_token(&token, "test-secret", future).is_none());

        // Tampered token rejected
        let tampered = format!("{}a", token);
        assert!(verify_session_token(&tampered, "test-secret", now).is_none());
    }
}
