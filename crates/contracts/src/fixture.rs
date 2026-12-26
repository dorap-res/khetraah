use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::errors::DomainError;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RuntimeEnvironment {
    Development,
    Staging,
    Test,
    Production,
}

impl RuntimeEnvironment {
    pub fn from_env_str(raw: &str) -> Self {
        match raw.trim().to_ascii_lowercase().as_str() {
            "prod" | "production" => Self::Production,
            "staging" | "stage" => Self::Staging,
            "test" => Self::Test,
            _ => Self::Development,
        }
    }

    pub fn is_production(self) -> bool {
        matches!(self, Self::Production)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GoldenScenarioFixture {
    pub fixture_id: String,
    pub schema_version: u32,
    pub sandbox_only: bool,
    pub notice: String,
    pub clock: FixtureClock,
    pub farm: FixtureFarm,
    pub tasks: Vec<FixtureTask>,
    pub dependencies: Vec<FixtureDependency>,
    pub providers: Vec<FixtureProvider>,
    pub quotes: Vec<FixtureQuote>,
    pub evidence: FixtureEvidence,
    pub assertions: Vec<FixtureAssertion>,
    #[serde(default)]
    pub decision_gates: Vec<FixtureDecisionGate>,
}

impl GoldenScenarioFixture {
    pub fn load_from_str(json: &str, env: RuntimeEnvironment) -> Result<Self, DomainError> {
        let fixture: Self = serde_json::from_str(json)
            .map_err(|e| DomainError::Validation(format!("invalid fixture JSON: {e}")))?;
        fixture.validate_allowed(env)?;
        Ok(fixture)
    }

    pub fn validate_allowed(&self, env: RuntimeEnvironment) -> Result<(), DomainError> {
        if self.sandbox_only && env.is_production() {
            return Err(DomainError::SandboxRefusedInProd(format!(
                "fixture {} is marked sandbox_only=true and cannot be loaded in production",
                self.fixture_id
            )));
        }
        Ok(())
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FixtureClock {
    pub start: DateTime<Utc>,
    pub timezone: String,
    pub breakdown: DateTime<Utc>,
    pub replacement_offer_expiry: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FixtureFarm {
    pub id: String,
    pub operator: String,
    pub plot: FixturePlot,
    pub season: String,
    pub crop_declared: String,
    pub location_precision: String,
    pub budget_paise: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FixturePlot {
    pub id: String,
    pub label: String,
    pub area_original: FixtureQuantity,
    pub area_ha: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FixtureQuantity {
    pub value: String,
    pub unit: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FixtureTask {
    pub id: String,
    pub skill: String,
    pub operation: String,
    pub latest_finish: Option<DateTime<Utc>>,
    pub desired_start: Option<DateTime<Utc>>,
    pub desired_end: Option<DateTime<Utc>>,
    pub duration_minutes: Option<i32>,
    pub worker_count: Option<i32>,
    pub must_precede: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FixtureDependency {
    pub predecessor: String,
    pub successor: String,
    pub kind: String,
    pub source: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FixtureProvider {
    pub id: String,
    pub service: String,
    pub status: String,
    pub asset: Option<String>,
    pub capacity: Option<i32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FixtureQuote {
    pub id: String,
    pub revision: i32,
    pub provider: String,
    pub start: DateTime<Utc>,
    pub end: DateTime<Utc>,
    pub price_type: Option<String>,
    #[serde(default)]
    pub lines: Vec<FixtureQuoteLine>,
    pub total_paise: Option<i64>,
    pub feasibility: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FixtureQuoteLine {
    pub kind: String,
    pub rate_paise: Option<i64>,
    pub quantity: Option<String>,
    pub basis: Option<String>,
    pub amount_paise: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FixtureEvidence {
    pub soil: FixtureSoilEvidence,
    pub seed: FixtureSeedEvidence,
    pub storage: FixtureStorageEvidence,
    pub finance: FixtureFinanceEvidence,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FixtureSoilEvidence {
    pub sample_plot: String,
    pub crop_declared: String,
    pub nitrogen_qualifier: Option<String>,
    pub phosphorus_literal: String,
    pub phosphorus_unit: Option<String>,
    pub expected_state: String,
    pub recommendation_dose: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FixtureSeedEvidence {
    pub lot_label: String,
    pub declared_germination_percent: Option<u8>,
    pub authorized_source_mode: String,
    pub expected_state: String,
    pub physical_authenticity: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FixtureStorageEvidence {
    pub declared_quantity: FixtureQuantity,
    pub normalized_kg: String,
    pub capacity: String,
    pub official_receipt: Option<String>,
    pub expected_action: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FixtureFinanceEvidence {
    pub regulated_partner_approved: bool,
    pub actual_offers: Vec<Value>,
    pub verified_receipt: bool,
    pub expected_action: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FixtureAssertion {
    pub step: String,
    pub capacity: Option<i32>,
    pub requested: Option<Vec<i32>>,
    pub expect: Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FixtureDecisionGate {
    pub required_evidence_task: String,
    pub blocks_decision: String,
    pub source: String,
    pub scope: String,
}
