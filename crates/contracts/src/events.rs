use std::collections::BTreeMap;

use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use uuid::Uuid;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ActorRef {
    pub kind: String,
    pub r#ref: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CanonicalEvent {
    pub event_id: Uuid,
    pub event_type: String,
    pub aggregate_type: String,
    pub aggregate_id: Uuid,
    pub aggregate_version: i64,
    pub occurred_at: DateTime<Utc>,
    pub producer: String,
    pub actor: ActorRef,
    pub trace_id: String,
    pub correlation_id: String,
    pub schema_version: i32,
    pub payload: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BreakdownReportedPayload {
    pub booking_id: Uuid,
    pub work_plan_id: Uuid,
    pub reason: String,
    pub future_slot_released: bool,
}

/// Recursively canonicalize a JSON value by sorting object keys deterministically.
fn canonicalize_value(value: &Value) -> Value {
    match value {
        Value::Object(map) => {
            let mut sorted = BTreeMap::new();
            for (k, v) in map {
                sorted.insert(k.clone(), canonicalize_value(v));
            }
            let mut out = serde_json::Map::new();
            for (k, v) in sorted {
                out.insert(k, v);
            }
            Value::Object(out)
        }
        Value::Array(items) => Value::Array(items.iter().map(canonicalize_value).collect()),
        other => other.clone(),
    }
}

/// Computes SHA-256 hex digest over a schema-normalized canonical JSON representation.
pub fn canonical_sha256_json<T: Serialize>(value: &T) -> String {
    let raw = serde_json::to_value(value).expect("serializable value");
    let canonical = canonicalize_value(&raw);
    let bytes = serde_json::to_vec(&canonical).expect("canonical json serialization");
    let digest = Sha256::digest(&bytes);
    hex::encode(digest)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn canonical_hash_is_key_order_independent() {
        let a = json!({"b": 1, "a": {"y": 2, "x": 3}});
        let b = json!({"a": {"x": 3, "y": 2}, "b": 1});
        assert_eq!(canonical_sha256_json(&a), canonical_sha256_json(&b));
    }
}
