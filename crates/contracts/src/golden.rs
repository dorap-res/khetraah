use chrono::{DateTime, Utc};
use schemars::JsonSchema;
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

use crate::common::{DecimalString, QuantityMeasurement};
use crate::domain::{DecisionGate, QuoteLine};
use crate::enums::{
    BookingState, CropSeason, DependencyKind, DependencySource, LocationPrecision,
    PhysicalAuthenticity, PriceType, RiskOverlay, SeedLookupState, SkillDomain, SoilReportState,
};

/// Root schema for synthetic golden scenario fixtures (e.g. `KhetRaah_Golden_Scenario_KR-001.json`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct GoldenScenario {
    pub fixture_id: String,
    pub schema_version: u32,
    pub sandbox_only: bool,
    pub notice: String,
    pub clock: ScenarioClock,
    pub farm: ScenarioFarm,
    pub tasks: Vec<ScenarioTask>,
    pub dependencies: Vec<ScenarioDependency>,
    pub providers: Vec<ScenarioProvider>,
    pub quotes: Vec<ScenarioQuote>,
    pub evidence: ScenarioEvidence,
    pub assertions: Vec<ScenarioAssertion>,
    pub decision_gates: Vec<DecisionGate>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct ScenarioClock {
    pub start: DateTime<Utc>,
    pub timezone: String,
    pub breakdown: DateTime<Utc>,
    pub replacement_offer_expiry: DateTime<Utc>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct ScenarioFarm {
    pub id: String,
    pub operator: String,
    pub plot: ScenarioPlot,
    pub season: CropSeason,
    pub crop_declared: String,
    pub location_precision: LocationPrecision,
    pub budget_paise: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct ScenarioPlot {
    pub id: String,
    pub label: String,
    pub area_original: QuantityMeasurement,
    pub area_ha: DecimalString,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct ScenarioTask {
    pub id: String,
    pub skill: SkillDomain,
    pub operation: String,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub latest_finish: Option<DateTime<Utc>>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub desired_start: Option<DateTime<Utc>>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub desired_end: Option<DateTime<Utc>>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub duration_minutes: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub worker_count: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub must_precede: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct ScenarioDependency {
    pub predecessor: String,
    pub successor: String,
    pub kind: DependencyKind,
    pub source: DependencySource,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct ScenarioProvider {
    pub id: String,
    pub service: SkillDomain,
    pub status: String,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub asset: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub capacity: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct ScenarioQuote {
    pub id: String,
    pub revision: u32,
    pub provider: String,
    pub start: DateTime<Utc>,
    pub end: DateTime<Utc>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub price_type: Option<PriceType>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub lines: Option<Vec<QuoteLine>>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub total_paise: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub feasibility: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct ScenarioEvidence {
    pub soil: ScenarioSoilEvidence,
    pub seed: ScenarioSeedEvidence,
    pub storage: ScenarioStorageEvidence,
    pub finance: ScenarioFinanceEvidence,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct ScenarioSoilEvidence {
    pub sample_plot: String,
    pub crop_declared: String,
    pub nitrogen_qualifier: String,
    pub phosphorus_literal: String,
    pub phosphorus_unit: Option<String>,
    pub expected_state: SoilReportState,
    pub recommendation_dose: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct ScenarioSeedEvidence {
    pub lot_label: String,
    pub declared_germination_percent: u8,
    pub authorized_source_mode: String,
    pub expected_state: SeedLookupState,
    pub physical_authenticity: PhysicalAuthenticity,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct ScenarioStorageEvidence {
    pub declared_quantity: QuantityMeasurement,
    pub normalized_kg: DecimalString,
    pub capacity: String,
    pub official_receipt: Option<String>,
    pub expected_action: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct ScenarioFinanceEvidence {
    pub regulated_partner_approved: bool,
    pub actual_offers: Vec<String>,
    pub verified_receipt: bool,
    pub expected_action: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct ScenarioAssertion {
    pub step: String,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub capacity: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub requested: Option<Vec<u32>>,
    pub expect: ScenarioExpectation,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, JsonSchema, ToSchema)]
#[serde(deny_unknown_fields)]
pub struct ScenarioExpectation {
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub task_count: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub forecast_paise: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub orders_created: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub machine: Option<BookingState>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub labour: Option<BookingState>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub labour_risk: Option<RiskOverlay>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub committed_paise: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub actual_paid_paise: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub quote_b_delta_paise: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub proposed_forecast_paise: Option<i64>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub new_order_count: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub provider_confirmed: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub same_response: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub seed: Option<SeedLookupState>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub soil: Option<SoilReportState>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub dose_released: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub seed_genuine_claim: Option<bool>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub outbound_referrals: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub finance_claim: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub max_reserved: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub accepted_requests: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none", default)]
    pub conflict_http: Option<u16>,
}

impl GoldenScenario {
    /// Verifies deterministic arithmetic and structural invariants of the fixture.
    pub fn validate_invariants(&self) -> Result<(), String> {
        if !self.sandbox_only {
            return Err("golden scenario fixture must set sandbox_only = true".to_string());
        }
        if self.assertions.len() != 9 {
            return Err(format!(
                "expected 9 assertion steps, found {}",
                self.assertions.len()
            ));
        }
        for quote in &self.quotes {
            if let (Some(lines), Some(total)) = (&quote.lines, quote.total_paise) {
                let sum: i64 = lines.iter().map(|l| l.amount_paise).sum();
                if sum != total {
                    return Err(format!(
                        "quote {} line sum {} != total_paise {}",
                        quote.id, sum, total
                    ));
                }
            }
        }
        Ok(())
    }
}
