use chrono::{DateTime, Utc};
use khetraah_contracts::dto::{ConfirmQuoteRequest, QuoteLineDto};
use khetraah_contracts::{compute_line_amount_paise, DomainError, Paise};

#[derive(Debug, Clone)]
pub struct QuoteConfirmSnapshot {
    pub state: String,
    pub revision: i32,
    pub terms_hash: String,
    pub total_paise: i64,
    pub expires_at: DateTime<Utc>,
}

/// Verifies integer-paise arithmetic for every line item and the snapshot total.
pub fn validate_quote_totals(
    lines: &[QuoteLineDto],
    total_paise: i64,
) -> Result<Paise, DomainError> {
    let mut sum = Paise::ZERO;
    for line in lines {
        if let (Some(rate), Some(qty)) = (line.rate_paise, line.quantity) {
            let expected = compute_line_amount_paise(rate, qty)?;
            if expected.value() != line.amount_paise {
                return Err(DomainError::Validation(format!(
                    "quote line {} amount {} does not match rate {} x qty {} ({})",
                    line.kind,
                    line.amount_paise,
                    rate,
                    qty,
                    expected.value()
                )));
            }
        }
        let line_amount = Paise::new(line.amount_paise)?;
        sum = sum.checked_add(line_amount)?;
    }

    let expected_total = Paise::new(total_paise)?;
    if sum != expected_total {
        return Err(DomainError::Validation(format!(
            "quote lines sum {} does not equal declared total {}",
            sum.value(),
            expected_total.value()
        )));
    }
    Ok(expected_total)
}

/// Validates all transactional guards before confirming a quote:
/// - quote must be OFFERED
/// - quote must not be expired at injected clock `now`
/// - revision, terms_hash, and acknowledged_total_paise must match exactly
/// - explicit valid consent must be present
pub fn validate_confirm_guards(
    snapshot: &QuoteConfirmSnapshot,
    req: &ConfirmQuoteRequest,
    now: DateTime<Utc>,
    consent_valid: bool,
) -> Result<(), DomainError> {
    if !consent_valid {
        return Err(DomainError::ConsentRequired(
            "valid non-withdrawn consent is required to confirm quote".to_string(),
        ));
    }

    if snapshot.state != "OFFERED" {
        return Err(DomainError::InvalidTransition(format!(
            "quote is in state {}, expected OFFERED",
            snapshot.state
        )));
    }

    if now >= snapshot.expires_at {
        return Err(DomainError::QuoteExpired(format!(
            "quote expired at {} (current time {})",
            snapshot.expires_at, now
        )));
    }

    if req.expected_revision != snapshot.revision {
        return Err(DomainError::TermsMismatch(format!(
            "expected revision {}, got {}",
            snapshot.revision, req.expected_revision
        )));
    }

    if req.terms_hash != snapshot.terms_hash {
        return Err(DomainError::TermsMismatch(
            "terms_hash mismatch on quote confirmation".to_string(),
        ));
    }

    if req.acknowledged_total_paise != snapshot.total_paise {
        return Err(DomainError::TermsMismatch(format!(
            "acknowledged_total_paise {} does not match quote total {}",
            req.acknowledged_total_paise, snapshot.total_paise
        )));
    }

    Ok(())
}
