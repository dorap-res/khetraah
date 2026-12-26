use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use thiserror::Error;
use uuid::Uuid;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum SoilReportStatus {
    NeedsCorrection,
    ReviewPending,
    Approved,
    Incomplete,
    Rejected,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ExtractedSoilField {
    pub key: String,
    pub literal: String,
    pub unit: Option<String>,
    pub provenance: String,
    pub confidence: f32,
}

impl ExtractedSoilField {
    pub fn is_unclear(&self) -> bool {
        let missing_unit = self
            .unit
            .as_deref()
            .map(str::trim)
            .map(str::is_empty)
            .unwrap_or(true);
        missing_unit || self.confidence < 0.85
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SoilHealthCardReport {
    pub id: Uuid,
    pub farmer_account_id: Uuid,
    pub plot_label: String,
    pub card_plot_label: String,
    pub crop_declared: String,
    pub sample_date: String,
    pub fields: Vec<ExtractedSoilField>,
    pub status: SoilReportStatus,
    pub unclear_fields: Vec<String>,
    pub plot_mismatch: bool,
    pub reviewer_id: Option<String>,
    pub reviewer_note_en: Option<String>,
    pub reviewer_note_mr: Option<String>,
    /// Strict guardrail (Buildbook:L352): MUST be `None` whenever any field is unclear
    /// OR report lacks qualified agronomist `Approved` sign-off.
    pub fertilizer_dose_guidance: Option<String>,
    pub dose_abstained: bool,
    pub abstention_reason: Option<String>,
    pub created_at: DateTime<Utc>,
    pub reviewed_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SubmitSoilCardRequest {
    pub farmer_account_id: Uuid,
    pub plot_label: String,
    pub card_plot_label: String,
    pub crop_declared: String,
    pub sample_date: String,
    pub fields: Vec<ExtractedSoilField>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AgronomistReviewRequest {
    pub agronomist_id: String,
    pub approve: bool,
    pub corrected_units: Vec<(String, String)>,
    pub explanation_en: String,
    pub explanation_mr: String,
    /// Optional dose guidance ONLY allowed when `approve == true` AND all unclear fields are resolved.
    pub fertilizer_dose_guidance: Option<String>,
}

#[derive(Debug, Error, PartialEq, Eq)]
pub enum MittiError {
    #[error("soil report {0} not found")]
    ReportNotFound(Uuid),
    #[error("agronomist {0} is not verified or verification has expired")]
    AgronomistNotEligible(String),
    #[error(
        "cannot release fertilizer dose guidance while unclear fields or plot mismatch remain"
    )]
    DoseGuidanceBlockedByUnclearEvidence,
}

impl SoilHealthCardReport {
    /// Creates a new Soil Health Card report. Always abstains from fertilizer dose guidance
    /// until a qualified agronomist verifies and signs off on clear fields.
    pub fn ingest(req: SubmitSoilCardRequest, now: DateTime<Utc>) -> Self {
        let plot_mismatch = !req
            .plot_label
            .trim()
            .eq_ignore_ascii_case(req.card_plot_label.trim());

        let unclear_fields: Vec<String> = req
            .fields
            .iter()
            .filter(|f| f.is_unclear())
            .map(|f| f.key.clone())
            .collect();

        let (status, abstention_reason) = if plot_mismatch {
            (
                SoilReportStatus::NeedsCorrection,
                Some("Plot mismatch between farmer selection and Soil Health Card; fertilizer dose guidance withheld.".to_string()),
            )
        } else if !unclear_fields.is_empty() {
            (
                SoilReportStatus::NeedsCorrection,
                Some(format!(
                    "Unclear measurement unit or low OCR confidence on fields [{}]; routed to qualified agronomist and fertilizer dose guidance withheld.",
                    unclear_fields.join(", ")
                )),
            )
        } else {
            (
                SoilReportStatus::ReviewPending,
                Some(
                    "Awaiting qualified agronomist sign-off before releasing fertilizer guidance."
                        .to_string(),
                ),
            )
        };

        Self {
            id: Uuid::new_v4(),
            farmer_account_id: req.farmer_account_id,
            plot_label: req.plot_label,
            card_plot_label: req.card_plot_label,
            crop_declared: req.crop_declared,
            sample_date: req.sample_date,
            fields: req.fields,
            status,
            unclear_fields,
            plot_mismatch,
            reviewer_id: None,
            reviewer_note_en: None,
            reviewer_note_mr: None,
            fertilizer_dose_guidance: None,
            dose_abstained: true,
            abstention_reason,
            created_at: now,
            reviewed_at: None,
        }
    }

    pub fn apply_agronomist_review(
        &mut self,
        req: AgronomistReviewRequest,
        now: DateTime<Utc>,
    ) -> Result<(), MittiError> {
        for (key, unit) in req.corrected_units {
            if let Some(field) = self
                .fields
                .iter_mut()
                .find(|f| f.key.eq_ignore_ascii_case(&key))
            {
                field.unit = Some(unit);
                field.confidence = 1.0;
                field.provenance = "AGRONOMIST_VERIFIED".to_string();
            }
        }

        self.unclear_fields = self
            .fields
            .iter()
            .filter(|f| f.is_unclear())
            .map(|f| f.key.clone())
            .collect();

        if !req.approve {
            self.status = SoilReportStatus::Incomplete;
            self.reviewer_id = Some(req.agronomist_id);
            self.reviewer_note_en = Some(req.explanation_en);
            self.reviewer_note_mr = Some(req.explanation_mr);
            self.fertilizer_dose_guidance = None;
            self.dose_abstained = true;
            self.abstention_reason = Some(
                "Agronomist marked report incomplete; fertilizer dose guidance withheld."
                    .to_string(),
            );
            self.reviewed_at = Some(now);
            return Ok(());
        }

        if self.plot_mismatch || !self.unclear_fields.is_empty() {
            if req.fertilizer_dose_guidance.is_some() {
                return Err(MittiError::DoseGuidanceBlockedByUnclearEvidence);
            }
            self.status = SoilReportStatus::Incomplete;
            self.reviewer_id = Some(req.agronomist_id);
            self.reviewer_note_en = Some(req.explanation_en);
            self.reviewer_note_mr = Some(req.explanation_mr);
            self.fertilizer_dose_guidance = None;
            self.dose_abstained = true;
            self.abstention_reason = Some(
                "Unclear units or plot mismatch remain; fertilizer dose guidance withheld."
                    .to_string(),
            );
            self.reviewed_at = Some(now);
            return Ok(());
        }

        self.status = SoilReportStatus::Approved;
        self.reviewer_id = Some(req.agronomist_id);
        self.reviewer_note_en = Some(req.explanation_en);
        self.reviewer_note_mr = Some(req.explanation_mr);
        self.fertilizer_dose_guidance = req.fertilizer_dose_guidance;
        self.dose_abstained = self.fertilizer_dose_guidance.is_none();
        self.abstention_reason = if self.dose_abstained {
            Some("Qualified agronomist provided interpretation without numeric dose.".to_string())
        } else {
            None
        };
        self.reviewed_at = Some(now);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unclear_unit_abstains_from_dose_and_blocks_premature_dose_release() {
        let now = Utc::now();
        let mut report = SoilHealthCardReport::ingest(
            SubmitSoilCardRequest {
                farmer_account_id: Uuid::new_v4(),
                plot_label: "East field".to_string(),
                card_plot_label: "East field".to_string(),
                crop_declared: "WHEAT".to_string(),
                sample_date: "2026-12-15".to_string(),
                fields: vec![
                    ExtractedSoilField {
                        key: "nitrogen".to_string(),
                        literal: "LOW".to_string(),
                        unit: Some("label".to_string()),
                        provenance: "OCR".to_string(),
                        confidence: 0.94,
                    },
                    ExtractedSoilField {
                        key: "phosphorus".to_string(),
                        literal: "18".to_string(),
                        unit: None,
                        provenance: "OCR".to_string(),
                        confidence: 0.72,
                    },
                ],
            },
            now,
        );

        assert_eq!(report.status, SoilReportStatus::NeedsCorrection);
        assert!(report.dose_abstained);
        assert!(report.fertilizer_dose_guidance.is_none());

        // Attempting to release dose without fixing unclear unit MUST fail.
        let bad = report.apply_agronomist_review(
            AgronomistReviewRequest {
                agronomist_id: "agro_khed_01".to_string(),
                approve: true,
                corrected_units: vec![],
                explanation_en: "Test".to_string(),
                explanation_mr: "चाचणी".to_string(),
                fertilizer_dose_guidance: Some("50 kg/acre DAP".to_string()),
            },
            now,
        );
        assert_eq!(
            bad.unwrap_err(),
            MittiError::DoseGuidanceBlockedByUnclearEvidence
        );

        // Once agronomist verifies unit and approves, Marathi explanation and guidance are permitted.
        report
            .apply_agronomist_review(
                AgronomistReviewRequest {
                    agronomist_id: "agro_khed_01".to_string(),
                    approve: true,
                    corrected_units: vec![("phosphorus".to_string(), "kg/ha".to_string())],
                    explanation_en: "Phosphorus verified at 18 kg/ha (medium).".to_string(),
                    explanation_mr: "स्फुरद १८ किग्रॅ/हेक्टर (मध्यम) प्रमाणित झाले आहे.".to_string(),
                    fertilizer_dose_guidance: Some(
                        "Apply recommended basal dose per approved regional schedule.".to_string(),
                    ),
                },
                now,
            )
            .unwrap();
        assert_eq!(report.status, SoilReportStatus::Approved);
        assert!(!report.dose_abstained);
        assert!(report.fertilizer_dose_guidance.is_some());
    }
}
