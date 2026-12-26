use serde::Serialize;
use serde_json::Value;
use sha2::{Digest, Sha256};
use thiserror::Error;

/// Errors that can occur during RFC 8785 JSON Canonicalization Scheme (JCS) encoding.
#[derive(Debug, Error)]
pub enum JcsError {
    #[error("failed to serialize value to JSON: {0}")]
    Serialization(#[from] serde_json::Error),
    #[error("non-finite floating point number cannot be canonicalized under RFC 8785")]
    NonFiniteNumber,
}

/// Canonicalizes a `serde_json::Value` according to RFC 8785 (JSON Canonicalization Scheme).
///
/// Key properties enforced:
/// - No insignificant whitespace.
/// - Object keys sorted lexicographically by UTF-16 code units (RFC 8785 Section 3.2.3).
/// - Strings escaped per RFC 8785 Section 3.2.2.2 (minimal escaping, lowercase hex for control chars).
/// - Numbers formatted deterministically without trailing `.0` for exact integers.
pub fn canonicalize_json(value: &Value) -> Result<String, JcsError> {
    let mut out = String::new();
    write_canonical(value, &mut out)?;
    Ok(out)
}

/// Serializes `payload` to RFC 8785 canonical JSON and computes its lowercase hex SHA-256 digest.
///
/// Used to populate and compare `request_idempotency.request_sha256`.
pub fn compute_request_sha256<T: Serialize>(payload: &T) -> Result<String, JcsError> {
    let value = serde_json::to_value(payload)?;
    let canonical = canonicalize_json(&value)?;
    let digest = Sha256::digest(canonical.as_bytes());
    Ok(hex::encode(digest))
}

fn write_canonical(value: &Value, out: &mut String) -> Result<(), JcsError> {
    match value {
        Value::Null => out.push_str("null"),
        Value::Bool(true) => out.push_str("true"),
        Value::Bool(false) => out.push_str("false"),
        Value::Number(num) => write_canonical_number(num, out)?,
        Value::String(s) => write_canonical_string(s, out),
        Value::Array(items) => {
            out.push('[');
            for (idx, item) in items.iter().enumerate() {
                if idx > 0 {
                    out.push(',');
                }
                write_canonical(item, out)?;
            }
            out.push(']');
        }
        Value::Object(map) => {
            let mut entries: Vec<(&String, &Value)> = map.iter().collect();
            // RFC 8785 Section 3.2.3: sort property names by UTF-16 code units.
            entries.sort_by(|(a, _), (b, _)| a.encode_utf16().cmp(b.encode_utf16()));
            out.push('{');
            for (idx, (k, v)) in entries.into_iter().enumerate() {
                if idx > 0 {
                    out.push(',');
                }
                write_canonical_string(k, out);
                out.push(':');
                write_canonical(v, out)?;
            }
            out.push('}');
        }
    }
    Ok(())
}

fn write_canonical_number(num: &serde_json::Number, out: &mut String) -> Result<(), JcsError> {
    if let Some(i) = num.as_i64() {
        out.push_str(&i.to_string());
        return Ok(());
    }
    if let Some(u) = num.as_u64() {
        out.push_str(&u.to_string());
        return Ok(());
    }
    if let Some(f) = num.as_f64() {
        if !f.is_finite() {
            return Err(JcsError::NonFiniteNumber);
        }
        if f == 0.0 {
            out.push('0');
            return Ok(());
        }
        // Format exact integral floats without `.0`
        if f.fract() == 0.0 && f.abs() < 1e21 {
            out.push_str(&format!("{:.0}", f));
            return Ok(());
        }
        // Standard shortest representation
        let s = serde_json::to_string(&f)?;
        out.push_str(&s);
        return Ok(());
    }
    Err(JcsError::NonFiniteNumber)
}

fn write_canonical_string(s: &str, out: &mut String) {
    out.push('"');
    for ch in s.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\u{0008}' => out.push_str("\\b"),
            '\u{000C}' => out.push_str("\\f"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => {
                out.push_str(&format!("\\u{:04x}", c as u32));
            }
            c => out.push(c),
        }
    }
    out.push('"');
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn canonicalizes_object_keys_deterministically() {
        let a = json!({"b": 1, "a": {"z": true, "y": [3, 2, 1]}});
        let b = json!({"a": {"y": [3, 2, 1], "z": true}, "b": 1});

        let ca = canonicalize_json(&a).unwrap();
        let cb = canonicalize_json(&b).unwrap();
        assert_eq!(ca, r#"{"a":{"y":[3,2,1],"z":true},"b":1}"#);
        assert_eq!(ca, cb);
        assert_eq!(
            compute_request_sha256(&a).unwrap(),
            compute_request_sha256(&b).unwrap()
        );
    }

    #[test]
    fn sorts_keys_by_utf16_code_units_per_rfc8785() {
        // RFC 8785 Section 3.2.3 example: U+E000 (BMP) sorts AFTER U+1F600 (surrogate pair D83D DE00)
        let input = json!({
            "\u{E000}": "private-use",
            "\u{1F600}": "grinning",
            "a": 1
        });
        let canonical = canonicalize_json(&input).unwrap();
        assert_eq!(
            canonical,
            "{\"a\":1,\"\u{1F600}\":\"grinning\",\"\u{E000}\":\"private-use\"}"
        );
    }

    #[test]
    fn escapes_control_characters_with_lowercase_hex() {
        let input = json!({"msg": "line1\nline2\t\u{0001}"});
        let canonical = canonicalize_json(&input).unwrap();
        assert_eq!(canonical, r#"{"msg":"line1\nline2\t\u0001"}"#);
    }
}
