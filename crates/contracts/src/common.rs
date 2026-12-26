use chrono::{DateTime, Utc};
use schemars::schema::{InstanceType, Schema, SchemaObject, StringValidation};
use schemars::{gen::SchemaGenerator, JsonSchema};
use serde::{de, Deserialize, Deserializer, Serialize, Serializer};
use serde_json::Value;
use utoipa::ToSchema;
use uuid::Uuid;

use crate::enums::{ActorKind, QuantityUnit};

/// Maximum number of rows allowed per cursor-paginated response.
pub const MAX_PAGE_LIMIT: u8 = 100;
/// Default number of rows returned per cursor-paginated response.
pub const DEFAULT_PAGE_LIMIT: u8 = 20;

/// RFC 9562 UUIDv7 regex pattern enforced in JSON Schema, OpenAPI, and Pydantic v2.
pub const UUID_V7_PATTERN: &str =
    "^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-7[0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$";

/// Decimal string regex pattern (no floats for quantities).
pub const DECIMAL_STRING_PATTERN: &str = "^[+-]?[0-9]+(\\.[0-9]+)?$";

/// A validated UUIDv7 wrapper that rejects non-v7 UUIDs on deserialization.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, ToSchema)]
#[schema(value_type = String, format = "uuid", pattern = "^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-7[0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$")]
pub struct UuidV7(Uuid);

impl UuidV7 {
    /// Generates a new UUIDv7 using the current system timestamp.
    pub fn now() -> Self {
        Self(Uuid::now_v7())
    }

    /// Wraps an existing UUID if and only if its version is 7.
    pub fn try_from_uuid(id: Uuid) -> Result<Self, &'static str> {
        if id.get_version_num() == 7 {
            Ok(Self(id))
        } else {
            Err("UUID must be version 7 (RFC 9562)")
        }
    }

    pub fn into_inner(self) -> Uuid {
        self.0
    }

    pub fn as_uuid(&self) -> &Uuid {
        &self.0
    }
}

impl Serialize for UuidV7 {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        self.0.serialize(serializer)
    }
}

impl<'de> Deserialize<'de> for UuidV7 {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let id = Uuid::deserialize(deserializer)?;
        Self::try_from_uuid(id).map_err(de::Error::custom)
    }
}

impl JsonSchema for UuidV7 {
    fn schema_name() -> String {
        "UuidV7".to_string()
    }

    fn json_schema(_gen: &mut SchemaGenerator) -> Schema {
        Schema::Object(SchemaObject {
            instance_type: Some(InstanceType::String.into()),
            string: Some(Box::new(StringValidation {
                pattern: Some(UUID_V7_PATTERN.to_string()),
                min_length: Some(36),
                max_length: Some(36),
            })),
            ..Default::default()
        })
    }
}

/// Exact decimal representation serialized as a JSON string (never IEEE-754 float).
#[derive(Debug, Clone, PartialEq, Eq, Hash, ToSchema)]
#[schema(value_type = String, pattern = "^[+-]?[0-9]+(\\.[0-9]+)?$")]
pub struct DecimalString(String);

impl DecimalString {
    pub fn new(raw: impl Into<String>) -> Result<Self, &'static str> {
        let s = raw.into();
        if Self::is_valid_decimal(&s) {
            Ok(Self(s))
        } else {
            Err("invalid decimal string; expected base-10 digits with optional decimal point")
        }
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }

    fn is_valid_decimal(s: &str) -> bool {
        if s.is_empty() {
            return false;
        }
        let body = s
            .strip_prefix('+')
            .or_else(|| s.strip_prefix('-'))
            .unwrap_or(s);
        if body.is_empty() {
            return false;
        }
        let mut parts = body.split('.');
        let int_part = parts.next().unwrap_or("");
        if int_part.is_empty() || !int_part.bytes().all(|b| b.is_ascii_digit()) {
            return false;
        }
        if let Some(frac_part) = parts.next() {
            if frac_part.is_empty() || !frac_part.bytes().all(|b| b.is_ascii_digit()) {
                return false;
            }
        }
        parts.next().is_none()
    }
}

impl Serialize for DecimalString {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(&self.0)
    }
}

impl<'de> Deserialize<'de> for DecimalString {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let s = String::deserialize(deserializer)?;
        Self::new(s).map_err(de::Error::custom)
    }
}

impl JsonSchema for DecimalString {
    fn schema_name() -> String {
        "DecimalString".to_string()
    }

    fn json_schema(_gen: &mut SchemaGenerator) -> Schema {
        Schema::Object(SchemaObject {
            instance_type: Some(InstanceType::String.into()),
            string: Some(Box::new(StringValidation {
                pattern: Some(DECIMAL_STRING_PATTERN.to_string()),
                ..Default::default()
            })),
            ..Default::default()
        })
    }
}

/// Quantity paired with its declared unit.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct QuantityMeasurement {
    pub value: DecimalString,
    pub unit: QuantityUnit,
}

/// Field-level validation error inside an RFC 9457 ProblemDetails payload.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct FieldError {
    pub field: String,
    pub code: String,
    pub message: String,
}

/// Unified RFC 9457 Problem Details error response.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct ProblemDetails {
    #[serde(rename = "type")]
    pub r#type: String,
    pub title: String,
    pub status: u16,
    pub code: String,
    pub detail: String,
    pub trace_id: String,
    pub retryable: bool,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub retry_after: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub next: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub field_errors: Vec<FieldError>,
}

impl ProblemDetails {
    pub fn new(
        status: u16,
        code: impl Into<String>,
        title: impl Into<String>,
        detail: impl Into<String>,
        next: Option<String>,
    ) -> Self {
        let code_str = code.into();
        Self {
            r#type: format!(
                "https://compliance.pilot.internal/problems/{}",
                code_str.to_lowercase().replace('_', "-")
            ),
            title: title.into(),
            status,
            code: code_str,
            detail: detail.into(),
            trace_id: format!("tr_{}", Uuid::new_v4().simple()),
            retryable: false,
            retry_after: None,
            next,
            field_errors: Vec::new(),
        }
    }
}

/// Cursor pagination query parameters (capped at 100 rows).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct CursorPageQuery {
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub cursor: Option<String>,
    #[serde(default = "default_page_limit")]
    #[schema(minimum = 1, maximum = 100, default = 20)]
    pub limit: u8,
}

fn default_page_limit() -> u8 {
    DEFAULT_PAGE_LIMIT
}

impl CursorPageQuery {
    /// Returns the effective page size, strictly clamped to `1..=100`.
    pub fn effective_limit(&self) -> u8 {
        self.limit.clamp(1, MAX_PAGE_LIMIT)
    }

    pub fn validate(&self) -> Result<(), &'static str> {
        if self.limit == 0 || self.limit > MAX_PAGE_LIMIT {
            Err("limit must be between 1 and 100")
        } else {
            Ok(())
        }
    }
}

/// Standard cursor pagination envelope capped at 100 items per page.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct CursorPage<T> {
    pub items: Vec<T>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub next_cursor: Option<String>,
    pub has_more: bool,
    #[schema(minimum = 1, maximum = 100)]
    pub limit: u8,
}

impl<T> CursorPage<T> {
    pub fn new(
        items: Vec<T>,
        next_cursor: Option<String>,
        limit: u8,
    ) -> Result<Self, &'static str> {
        if limit == 0 || limit > MAX_PAGE_LIMIT {
            return Err("limit must be between 1 and 100");
        }
        if items.len() > MAX_PAGE_LIMIT as usize {
            return Err("items length cannot exceed 100");
        }
        let has_more = next_cursor.is_some();
        Ok(Self {
            items,
            next_cursor,
            has_more,
            limit,
        })
    }
}

/// Actor metadata attached to events and audit records.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct ActorRef {
    pub kind: ActorKind,
    #[serde(rename = "ref")]
    pub actor_ref: String,
}

/// Canonical domain event envelope persisted to transactional outbox.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, JsonSchema, ToSchema)]
pub struct CanonicalEventEnvelope {
    pub event_id: String,
    pub aggregate_type: String,
    pub aggregate_id: String,
    pub aggregate_version: i64,
    pub event_type: String,
    pub occurred_at: DateTime<Utc>,
    pub actor: ActorRef,
    pub payload: Value,
    pub correlation_id: String,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub causation_id: Option<String>,
    pub schema_version: u32,
}
