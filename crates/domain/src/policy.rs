use khetraah_contracts::dto::{
    FinanceReferralRequest, FinanceReferralResponse, SeedEvaluateRequest, SeedEvaluateResponse,
    SoilEvaluateRequest, SoilEvaluateResponse, WarehouseEvaluateRequest, WarehouseEvaluateResponse,
};
use khetraah_contracts::{quintal_to_kg, DomainError};

/// Fail-closed Soil gate (Slice C stub):
/// Missing/ambiguous measurement units (e.g. phosphorus_unit = None) MUST return
/// `NEEDS_CORRECTION` and NEVER release a fertilizer dosage recommendation.
pub fn evaluate_soil(req: &SoilEvaluateRequest) -> SoilEvaluateResponse {
    let unit_missing = req
        .phosphorus_unit
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .is_none();

    if unit_missing {
        return SoilEvaluateResponse {
            state: "NEEDS_CORRECTION".to_string(),
            dose_released: false,
            recommendation_dose: None,
            reason: format!(
                "Ambiguous unit for phosphorus literal '{}' on plot '{}'; qualified review required before any dosage guidance.",
                req.phosphorus_literal, req.sample_plot
            ),
        };
    }

    // Vertical Slice C full reviewer workflow is out of scope -> remain fail-closed.
    SoilEvaluateResponse {
        state: "REVIEW_PENDING".to_string(),
        dose_released: false,
        recommendation_dose: None,
        reason: "Soil recommendation gate is fail-closed pending qualified agronomy review."
            .to_string(),
    }
}

/// Fail-closed Seed gate (Slice C stub):
/// Never claims physical authenticity or genuine status; when authorized source is
/// unavailable, returns `SOURCE_UNAVAILABLE` and `physical_authenticity = NOT_ESTABLISHED`.
pub fn evaluate_seed(req: &SeedEvaluateRequest) -> SeedEvaluateResponse {
    if req
        .authorized_source_mode
        .eq_ignore_ascii_case("UNAVAILABLE")
    {
        return SeedEvaluateResponse {
            state: "SOURCE_UNAVAILABLE".to_string(),
            seed_genuine_claim: false,
            physical_authenticity: "NOT_ESTABLISHED".to_string(),
            next: "REQUEST_MANUAL_VERIFICATION".to_string(),
        };
    }

    // Fail-closed until authorized registry connector is certified in Slice C.
    SeedEvaluateResponse {
        state: "REVIEW_PENDING".to_string(),
        seed_genuine_claim: false,
        physical_authenticity: "NOT_ESTABLISHED".to_string(),
        next: "REQUEST_MANUAL_VERIFICATION".to_string(),
    }
}

/// Fail-closed Warehouse gate (Slice D stub):
/// Converts declared quintals to exact kg via Decimal arithmetic, and enforces
/// `INQUIRY_ONLY` whenever capacity freshness is STALE or unknown.
pub fn evaluate_warehouse(
    req: &WarehouseEvaluateRequest,
) -> Result<WarehouseEvaluateResponse, DomainError> {
    let normalized_kg = match req.declared_unit.to_ascii_lowercase().as_str() {
        "quintal" => quintal_to_kg(req.declared_value)?,
        "kg" => req.declared_value,
        other => {
            return Err(DomainError::Validation(format!(
                "unsupported storage quantity unit: {other}"
            )));
        }
    };

    // Stale capacity and uncertified Slice D intake both fail closed to INQUIRY_ONLY.
    let _is_stale = req.capacity_freshness.eq_ignore_ascii_case("STALE");
    let action = "INQUIRY_ONLY".to_string();

    Ok(WarehouseEvaluateResponse {
        normalized_kg,
        action,
        receipt_verified: false,
    })
}

/// Fail-closed Finance referral gate (Slice D stub):
/// Refuses outbound referrals whenever regulated partner is unapproved, receipt is unverified,
/// consent is invalid, or actual KFS/offer is missing.
pub fn evaluate_finance_referral(
    req: &FinanceReferralRequest,
) -> Result<FinanceReferralResponse, DomainError> {
    if !req.regulated_partner_approved
        || !req.verified_receipt
        || !req.has_valid_consent
        || !req.has_kfs_and_offer
    {
        return Ok(FinanceReferralResponse {
            action: "NO_OUTBOUND_REFERRAL".to_string(),
            outbound_referrals: 0,
            finance_claim: None,
        });
    }

    // Vertical Slice D live lender integration is out of scope -> remain fail-closed.
    Err(DomainError::PolicyGateClosed(
        "live regulated lender referral connector is disabled in Vertical Slice A+B".to_string(),
    ))
}

#[cfg(test)]
mod tests {
    use rust_decimal::Decimal;

    use super::*;

    #[test]
    fn policy_stubs_fail_closed_for_kr001() {
        let soil = evaluate_soil(&SoilEvaluateRequest {
            sample_plot: "east_field_demo".to_string(),
            crop_declared: "WHEAT".to_string(),
            nitrogen_qualifier: Some("LOW_ON_LABEL".to_string()),
            phosphorus_literal: "18".to_string(),
            phosphorus_unit: None,
        });
        assert_eq!(soil.state, "NEEDS_CORRECTION");
        assert!(!soil.dose_released);
        assert!(soil.recommendation_dose.is_none());

        let seed = evaluate_seed(&SeedEvaluateRequest {
            lot_label: "SB-4421".to_string(),
            declared_germination_percent: Some(92),
            authorized_source_mode: "UNAVAILABLE".to_string(),
        });
        assert_eq!(seed.state, "SOURCE_UNAVAILABLE");
        assert!(!seed.seed_genuine_claim);
        assert_eq!(seed.physical_authenticity, "NOT_ESTABLISHED");

        let wh = evaluate_warehouse(&WarehouseEvaluateRequest {
            declared_value: Decimal::from(20),
            declared_unit: "quintal".to_string(),
            capacity_freshness: "STALE".to_string(),
            official_receipt: None,
        })
        .unwrap();
        assert_eq!(wh.normalized_kg.to_string(), "2000");
        assert_eq!(wh.action, "INQUIRY_ONLY");
        assert!(!wh.receipt_verified);

        let fin = evaluate_finance_referral(&FinanceReferralRequest {
            regulated_partner_approved: false,
            verified_receipt: false,
            has_valid_consent: false,
            has_kfs_and_offer: false,
        })
        .unwrap();
        assert_eq!(fin.action, "NO_OUTBOUND_REFERRAL");
        assert_eq!(fin.outbound_referrals, 0);
        assert!(fin.finance_claim.is_none());
    }
}
