use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use thiserror::Error;
use uuid::Uuid;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ReconciliationStatus {
    PendingFpoReconciliation,
    ReconciledByFpo,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct JournalLine {
    pub account_code: String,
    pub debit_paise: i64,
    pub credit_paise: i64,
}

/// Two-party cash acknowledgement + balanced double-entry journal (Buildbook:L119).
/// Requires both farmer and provider acknowledgement; never claims a digital PSP transfer.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CashAcknowledgement {
    pub id: Uuid,
    pub booking_id: Uuid,
    pub service_kind: String,
    pub amount_paise: i64,
    pub currency: String,
    pub farmer_account_id: Uuid,
    pub provider_id: String,
    pub farmer_acknowledged: bool,
    pub provider_acknowledged: bool,
    pub receipt_ref: String,
    pub payment_mode: String,
    pub journal_lines: Vec<JournalLine>,
    pub reconciliation_status: ReconciliationStatus,
    pub reconciled_by_fpo_id: Option<String>,
    pub reconciliation_note: Option<String>,
    pub created_at: DateTime<Utc>,
    pub reconciled_at: Option<DateTime<Utc>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RecordCashAckRequest {
    pub booking_id: Uuid,
    pub service_kind: String,
    pub amount_paise: i64,
    pub farmer_account_id: Uuid,
    pub provider_id: String,
    pub farmer_acknowledged: bool,
    pub provider_acknowledged: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FpoReconcileRequest {
    pub cash_ack_id: Uuid,
    pub fpo_coordinator_id: String,
    pub reconciliation_note: String,
}

#[derive(Debug, Error, PartialEq, Eq)]
pub enum SettlementError {
    #[error("cash amount must be positive integer paise")]
    InvalidAmount,
    #[error("both farmer and provider must acknowledge cash payment")]
    RequiresTwoPartyAcknowledgement,
    #[error("cash acknowledgement {0} not found")]
    NotFound(Uuid),
    #[error("cash acknowledgement {0} already reconciled")]
    AlreadyReconciled(Uuid),
    #[error("journal entry is unbalanced")]
    UnbalancedJournal,
}

impl CashAcknowledgement {
    pub fn create(
        req: RecordCashAckRequest,
        now: DateTime<Utc>,
    ) -> Result<Self, SettlementError> {
        if req.amount_paise <= 0 {
            return Err(SettlementError::InvalidAmount);
        }
        if !(req.farmer_acknowledged && req.provider_acknowledged) {
            return Err(SettlementError::RequiresTwoPartyAcknowledgement);
        }

        let journal_lines = vec![
            JournalLine {
                account_code: "CASH_SETTLED_DIRECT".to_string(),
                debit_paise: req.amount_paise,
                credit_paise: 0,
            },
            JournalLine {
                account_code: "PROVIDER_SERVICE_RECEIVABLE".to_string(),
                debit_paise: 0,
                credit_paise: req.amount_paise,
            },
        ];

        let total_debit: i64 = journal_lines.iter().map(|l| l.debit_paise).sum();
        let total_credit: i64 = journal_lines.iter().map(|l| l.credit_paise).sum();
        if total_debit != total_credit {
            return Err(SettlementError::UnbalancedJournal);
        }

        let id = Uuid::new_v4();
        Ok(Self {
            id,
            booking_id: req.booking_id,
            service_kind: req.service_kind,
            amount_paise: req.amount_paise,
            currency: "INR".to_string(),
            farmer_account_id: req.farmer_account_id,
            provider_id: req.provider_id,
            farmer_acknowledged: true,
            provider_acknowledged: true,
            receipt_ref: format!("CASH-KHED-{}", id.to_string()[..8].to_uppercase()),
            payment_mode: "CASH_TWO_PARTY_ACK".to_string(),
            journal_lines,
            reconciliation_status: ReconciliationStatus::PendingFpoReconciliation,
            reconciled_by_fpo_id: None,
            reconciliation_note: None,
            created_at: now,
            reconciled_at: None,
        })
    }

    pub fn reconcile(
        &mut self,
        fpo_coordinator_id: String,
        note: String,
        now: DateTime<Utc>,
    ) -> Result<(), SettlementError> {
        if self.reconciliation_status == ReconciliationStatus::ReconciledByFpo {
            return Err(SettlementError::AlreadyReconciled(self.id));
        }
        self.reconciliation_status = ReconciliationStatus::ReconciledByFpo;
        self.reconciled_by_fpo_id = Some(fpo_coordinator_id);
        self.reconciliation_note = Some(note);
        self.reconciled_at = Some(now);
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cash_ack_requires_two_party_confirmation_and_balances_journal() {
        let now = Utc::now();
        let unilateral = CashAcknowledgement::create(
            RecordCashAckRequest {
                booking_id: Uuid::new_v4(),
                service_kind: "YANTRA".to_string(),
                amount_paise: 240_000,
                farmer_account_id: Uuid::new_v4(),
                provider_id: "machine_khed_01".to_string(),
                farmer_acknowledged: true,
                provider_acknowledged: false,
            },
            now,
        );
        assert_eq!(
            unilateral.unwrap_err(),
            SettlementError::RequiresTwoPartyAcknowledgement
        );

        let mut ack = CashAcknowledgement::create(
            RecordCashAckRequest {
                booking_id: Uuid::new_v4(),
                service_kind: "YANTRA".to_string(),
                amount_paise: 240_000,
                farmer_account_id: Uuid::new_v4(),
                provider_id: "machine_khed_01".to_string(),
                farmer_acknowledged: true,
                provider_acknowledged: true,
            },
            now,
        )
        .unwrap();

        let debit: i64 = ack.journal_lines.iter().map(|l| l.debit_paise).sum();
        let credit: i64 = ack.journal_lines.iter().map(|l| l.credit_paise).sum();
        assert_eq!(debit, 240_000);
        assert_eq!(credit, 240_000);
        assert_eq!(
            ack.reconciliation_status,
            ReconciliationStatus::PendingFpoReconciliation
        );

        ack.reconcile(
            "fpo_coord_01".to_string(),
            "Verified cash receipt in Khed FPO register".to_string(),
            now,
        )
        .unwrap();
        assert_eq!(
            ack.reconciliation_status,
            ReconciliationStatus::ReconciledByFpo
        );
    }
}
