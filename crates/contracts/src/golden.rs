use chrono::{DateTime, Utc};
use khetraah_domain::{DomainError, NonNegativePaise, Quantity, RuntimeEnvironment};
use serde::{Deserialize, Serialize};
use thiserror::Error;
use utoipa::ToSchema;

#[derive(Debug, Error)]
pub enum FixtureError {
    #[error(transparent)]
    Domain(#[from] DomainError),
    #[error("invalid golden fixture arithmetic for quote {quote_id}: lines sum to {computed_paise}, declared total_paise={declared_paise}")]
    QuoteTotalMismatch {
        quote_id: String,
        computed_paise: i64,
        declared_paise: i64,
    },
    #[error("invalid golden fixture schema: {0}")]
    InvalidSchema(String),
}

/// Complete typed representation of `KhetRaah_Golden_Scenario_KR-001.json`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
pub struct GoldenScenarioFixture {
    pub fixture_id: String,
    pub schema_version: u32,
    pub sandbox_only: bool,
    pub notice: String,
    pub clock: GoldenClock,
    pub farm: GoldenFarm,
    pub tasks: Vec<GoldenTask>,
    pub dependencies: Vec<GoldenDependency>,
    pub providers: Vec<GoldenProvider>,
    pub quotes: Vec<GoldenQuote>,
    pub evidence: GoldenEvidenceBundle,
    pub assertions: Vec<GoldenAssertion>,
    pub decision_gates: Vec<GoldenDecisionGate>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub struct GoldenClock {
    pub start: DateTime<Utc>,
    pub timezone: String,
    pub breakdown: DateTime<Utc>,
    pub replacement_offer_expiry: DateTime<Utc>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub struct GoldenFarm {
    pub id: String,
    pub operator: String,
    pub plot: GoldenPlot,
    pub season: String,
    pub crop_declared: String,
    pub location_precision: String,
    pub budget_paise: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub struct GoldenPlot {
    pub id: String,
    pub label: String,
    pub area_original: GoldenMeasuredValue,
    pub area_ha: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub struct GoldenMeasuredValue {
    pub value: String,
    pub unit: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub struct GoldenTask {
    pub id: String,
    pub skill: String,
    pub operation: String,
    #[serde(default)]
    pub latest_finish: Option<DateTime<Utc>>,
    #[serde(default)]
    pub desired_start: Option<DateTime<Utc>>,
    #[serde(default)]
    pub desired_end: Option<DateTime<Utc>>,
    #[serde(default)]
    pub duration_minutes: Option<u32>,
    #[serde(default)]
    pub worker_count: Option<u32>,
    #[serde(default)]
    pub must_precede: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub struct GoldenDependency {
    pub predecessor: String,
    pub successor: String,
    pub kind: String,
    pub source: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub struct GoldenProvider {
    pub id: String,
    pub service: String,
    pub status: String,
    #[serde(default)]
    pub asset: Option<String>,
    #[serde(default)]
    pub capacity: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub struct GoldenQuote {
    pub id: String,
    pub revision: u32,
    pub provider: String,
    pub start: DateTime<Utc>,
    pub end: DateTime<Utc>,
    #[serde(default)]
    pub price_type: Option<String>,
    #[serde(default)]
    pub lines: Vec<GoldenQuoteLine>,
    #[serde(default)]
    pub total_paise: Option<i64>,
    #[serde(default)]
    pub feasibility: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub struct GoldenQuoteLine {
    pub kind: String,
    #[serde(default)]
    pub rate_paise: Option<i64>,
    #[serde(default)]
    pub quantity: Option<String>,
    #[serde(default)]
    pub basis: Option<String>,
    pub amount_paise: i64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
pub struct GoldenEvidenceBundle {
    pub soil: GoldenSoilEvidence,
    pub seed: GoldenSeedEvidence,
    pub storage: GoldenStorageEvidence,
    pub finance: GoldenFinanceEvidence,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub struct GoldenSoilEvidence {
    pub sample_plot: String,
    pub crop_declared: String,
    pub nitrogen_qualifier: String,
    pub phosphorus_literal: String,
    pub phosphorus_unit: Option<String>,
    pub expected_state: String,
    pub recommendation_dose: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub struct GoldenSeedEvidence {
    pub lot_label: String,
    pub declared_germination_percent: u8,
    pub authorized_source_mode: String,
    pub expected_state: String,
    pub physical_authenticity: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub struct GoldenStorageEvidence {
    pub declared_quantity: GoldenMeasuredValue,
    pub normalized_kg: String,
    pub capacity: String,
    pub official_receipt: Option<String>,
    pub expected_action: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
pub struct GoldenFinanceEvidence {
    pub regulated_partner_approved: bool,
    pub actual_offers: Vec<serde_json::Value>,
    pub verified_receipt: bool,
    pub expected_action: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
pub struct GoldenAssertion {
    pub step: String,
    #[serde(default)]
    pub capacity: Option<u32>,
    #[serde(default)]
    pub requested: Option<Vec<u32>>,
    pub expect: serde_json::Value,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub struct GoldenDecisionGate {
    pub required_evidence_task: String,
    pub blocks_decision: String,
    pub source: String,
    pub scope: String,
}

impl GoldenScenarioFixture {
    /// Validates environment safety (rejects `sandbox_only` in production) and exact integer-paise arithmetic.
    pub fn validate_for_environment(&self, env: RuntimeEnvironment) -> Result<(), FixtureError> {
        env.ensure_sandbox_allowed(self.sandbox_only)?;

        NonNegativePaise::new(self.farm.budget_paise)?;
        Quantity::parse(&self.farm.plot.area_original.value)?;
        Quantity::parse(&self.farm.plot.area_ha)?;
        Quantity::parse(&self.evidence.storage.declared_quantity.value)?;
        Quantity::parse(&self.evidence.storage.normalized_kg)?;

        for quote in &self.quotes {
            if quote.start >= quote.end {
                return Err(FixtureError::InvalidSchema(format!(
                    "quote {} has invalid [start, end) window",
                    quote.id
                )));
            }
            if let Some(declared_total) = quote.total_paise {
                NonNegativePaise::new(declared_total)?;
                let mut sum = NonNegativePaise::ZERO;
                for line in &quote.lines {
                    let amt = NonNegativePaise::new(line.amount_paise)?;
                    if let (Some(rate), Some(qty_str)) = (line.rate_paise, line.quantity.as_deref())
                    {
                        let r = NonNegativePaise::new(rate)?;
                        let q = Quantity::parse(qty_str)?;
                        let computed_line = r.multiply_quantity_half_up(q)?;
                        if computed_line != amt {
                            return Err(FixtureError::QuoteTotalMismatch {
                                quote_id: quote.id.clone(),
                                computed_paise: computed_line.value(),
                                declared_paise: amt.value(),
                            });
                        }
                    }
                    sum = sum.checked_add(amt)?;
                }
                if sum.value() != declared_total {
                    return Err(FixtureError::QuoteTotalMismatch {
                        quote_id: quote.id.clone(),
                        computed_paise: sum.value(),
                        declared_paise: declared_total,
                    });
                }
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn golden_fixture_kr_001_parses_validates_and_refuses_production() {
        let raw = include_str!("../../../KhetRaah_Golden_Scenario_KR-001.json");
        let fixture: GoldenScenarioFixture =
            serde_json::from_str(raw).expect("KR-GOLDEN-001 must deserialize cleanly");

        assert_eq!(fixture.fixture_id, "KR-GOLDEN-001");
        assert!(fixture.sandbox_only);
        assert_eq!(fixture.tasks.len(), 3);
        assert_eq!(fixture.quotes.len(), 4);
        assert_eq!(fixture.assertions.len(), 9);

        // Allowed in Test / Development
        fixture
            .validate_for_environment(RuntimeEnvironment::Test)
            .expect("KR-GOLDEN-001 must pass arithmetic and schema checks");

        // MUST fail closed in Production
        let err = fixture
            .validate_for_environment(RuntimeEnvironment::Production)
            .expect_err("production must reject sandbox_only fixture");
        assert!(matches!(
            err,
            FixtureError::Domain(DomainError::SandboxForbiddenInProduction)
        ));

        // Round-trip serialization check
        let serialized = serde_json::to_string(&fixture).unwrap();
        let reparsed: GoldenScenarioFixture = serde_json::from_str(&serialized).unwrap();
        assert_eq!(fixture, reparsed);
    }
}
