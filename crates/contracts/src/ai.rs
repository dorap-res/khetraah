use schemars::schema::{Schema, SchemaObject};
use schemars::{gen::SchemaGenerator, JsonSchema};
use serde::{de, Deserialize, Deserializer, Serialize, Serializer};
use utoipa::openapi::schema::{ObjectBuilder, SchemaType, Type};
use utoipa::openapi::RefOr;
use utoipa::{PartialSchema, ToSchema};

use crate::common::UuidV7;
use crate::enums::{
    DependencyKind, DependencySource, IntentAction, QuantityUnit, RiskOverlay, SkillDomain,
    SlotProvenance,
};

/// Marker type that strictly serializes and deserializes as JSON boolean `true`.
/// Enforces the architectural invariant that AI outputs are proposals only.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Default)]
pub struct ProposalOnlyTrue;

impl PartialSchema for ProposalOnlyTrue {
    fn schema() -> RefOr<utoipa::openapi::Schema> {
        ObjectBuilder::new()
            .schema_type(SchemaType::Type(Type::Boolean))
            .enum_values(Some([true]))
            .default(Some(serde_json::Value::Bool(true)))
            .build()
            .into()
    }
}

impl ToSchema for ProposalOnlyTrue {}

impl Serialize for ProposalOnlyTrue {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_bool(true)
    }
}

impl<'de> Deserialize<'de> for ProposalOnlyTrue {
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let val = bool::deserialize(deserializer)?;
        if val {
            Ok(Self)
        } else {
            Err(de::Error::custom(
                "proposal_only must be true; AI outputs cannot execute business writes",
            ))
        }
    }
}

impl JsonSchema for ProposalOnlyTrue {
    fn schema_name() -> String {
        "ProposalOnlyTrue".to_string()
    }

    fn json_schema(_gen: &mut SchemaGenerator) -> Schema {
        Schema::Object(SchemaObject {
            const_value: Some(serde_json::Value::Bool(true)),
            ..Default::default()
        })
    }
}

/// Typed slot extracted from user text, ASR transcript, OCR, or authorized source.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct Slot {
    pub key: String,
    #[serde(default)]
    pub literal: Option<String>,
    /// Normalized decimal or canonical identifier string (never float).
    #[serde(default)]
    pub normalized: Option<String>,
    #[serde(default)]
    pub unit: Option<QuantityUnit>,
    pub provenance: SlotProvenance,
    pub needs_confirmation: bool,
    #[serde(default)]
    pub evidence_ref: Option<String>,
}

/// Proposed dependency edge between multi-intent draft tasks (`PL-02`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct ProposedEdge {
    pub predecessor: String,
    pub successor: String,
    pub kind: DependencyKind,
    pub source: DependencySource,
}

/// Single parsed intent within an AI interpretation proposal.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct Intent {
    pub skill: SkillDomain,
    pub action: IntentAction,
    #[serde(default)]
    pub operation: Option<String>,
    pub slots: Vec<Slot>,
    pub uncertain_fields: Vec<String>,
}

/// Canonical AI interpretation proposal reconciled across Buildbook Sec 4.1, Sec 6.2, and PL-02.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct Interpretation {
    pub request_id: UuidV7,
    pub language: String,
    pub intents: Vec<Intent>,
    pub proposed_edges: Vec<ProposedEdge>,
    pub missing_fields: Vec<String>,
    #[serde(default)]
    pub clarification_question: Option<String>,
    pub evidence_refs: Vec<String>,
    pub risk_flags: Vec<RiskOverlay>,
    pub needs_review: bool,
    pub model_id: String,
    pub prompt_version: String,
    pub proposal_only: ProposalOnlyTrue,
}
