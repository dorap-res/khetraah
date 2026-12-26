use std::collections::HashMap;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::RwLock;

use chrono::{DateTime, Duration, NaiveDate, Utc};
use serde::{Deserialize, Serialize};
use thiserror::Error;
use uuid::Uuid;

use crate::flags::{Channel, ClusterFeatureFlags, GateError, Vertical};
use crate::identity::{
    Account, AccountVerificationStatus, ChannelIdentityLink, FpoAssistedOnboardingRequest,
    FpoVerificationConfirmation, GuestGeneralInfo, IdentityError,
};
use crate::mazdoor::{
    build_labour_quote, ConfirmLabourQuoteRequest, CreateLabourQuoteRequest, CrewCapacitySlot,
    LabourBooking, LabourQuote, MazdoorError,
};
use crate::mitti::{
    AgronomistReviewRequest, MittiError, SoilHealthCardReport, SubmitSoilCardRequest,
};
use crate::onboarding::{PilotSupplyReadiness, SupplyRegistry};
use crate::settlement::{
    CashAcknowledgement, FpoReconcileRequest, RecordCashAckRequest, SettlementError,
};
use crate::yantra::{
    build_machine_quote, BookingStatus, ConfirmMachineQuoteRequest, CreateMachineQuoteRequest,
    MachineBooking, MachineClaim, MachineClaimState, MachineQuote, YantraError,
};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AuditEvent {
    pub id: Uuid,
    pub event_type: String,
    pub actor: String,
    pub detail: String,
    pub occurred_at: DateTime<Utc>,
}

#[derive(Debug, Error)]
pub enum StoreError {
    #[error(transparent)]
    Gate(#[from] GateError),
    #[error(transparent)]
    Identity(#[from] IdentityError),
    #[error(transparent)]
    Yantra(#[from] YantraError),
    #[error(transparent)]
    Mazdoor(#[from] MazdoorError),
    #[error(transparent)]
    Mitti(#[from] MittiError),
    #[error(transparent)]
    Settlement(#[from] SettlementError),
    #[error("sandbox_only fixture refused in production mode")]
    SandboxFixtureRefused,
}

#[derive(Default)]
struct StoreInner {
    accounts: HashMap<Uuid, Account>,
    channel_subject_index: HashMap<(Channel, String), Uuid>,
    machine_quotes: HashMap<Uuid, MachineQuote>,
    machine_claims: Vec<MachineClaim>,
    machine_bookings: HashMap<Uuid, MachineBooking>,
    machine_idempotency: HashMap<(Uuid, String), (String, Uuid)>,
    labour_quotes: HashMap<Uuid, LabourQuote>,
    crew_slots: HashMap<(String, NaiveDate), CrewCapacitySlot>,
    labour_bookings: HashMap<Uuid, LabourBooking>,
    labour_idempotency: HashMap<(Uuid, String), (String, Uuid)>,
    soil_reports: HashMap<Uuid, SoilHealthCardReport>,
    cash_acks: HashMap<Uuid, CashAcknowledgement>,
    audit_log: Vec<AuditEvent>,
}

/// Thread-safe transactional repository for the local-supply pilot.
///
/// Tracks `downstream_write_count` strictly so integration tests can prove
/// zero downstream writes occur when gated verticals or channels are requested.
pub struct PilotStore {
    flags: ClusterFeatureFlags,
    supply: SupplyRegistry,
    inner: RwLock<StoreInner>,
    downstream_write_count: AtomicU64,
}

impl PilotStore {
    pub fn new_pilot_launch(now: DateTime<Utc>) -> Self {
        Self {
            flags: ClusterFeatureFlags::pilot_launch(),
            supply: SupplyRegistry::khed_pilot_local_supply(now),
            inner: RwLock::new(StoreInner::default()),
            downstream_write_count: AtomicU64::new(0),
        }
    }

    pub fn flags(&self) -> ClusterFeatureFlags {
        self.flags
    }

    pub fn supply_registry(&self) -> &SupplyRegistry {
        &self.supply
    }

    pub fn supply_readiness(&self, now: DateTime<Utc>) -> PilotSupplyReadiness {
        self.supply.readiness(now)
    }

    pub fn guest_general_info(&self) -> GuestGeneralInfo {
        GuestGeneralInfo::from_flags(&self.flags)
    }

    pub fn downstream_write_count(&self) -> u64 {
        self.downstream_write_count.load(Ordering::SeqCst)
    }

    pub fn audit_events(&self) -> Vec<AuditEvent> {
        self.inner.read().unwrap().audit_log.clone()
    }

    /// Production guard: refuses any JSON fixture marked `"sandbox_only": true`.
    pub fn validate_production_payload(payload: &serde_json::Value) -> Result<(), StoreError> {
        if payload
            .get("sandbox_only")
            .and_then(serde_json::Value::as_bool)
            .unwrap_or(false)
        {
            return Err(StoreError::SandboxFixtureRefused);
        }
        Ok(())
    }

    /// Explicitly checks a vertical gate before any operation. Zero writes occur on denial.
    pub fn check_vertical_gate(&self, vertical: Vertical) -> Result<(), StoreError> {
        self.flags.require_vertical(vertical)?;
        Ok(())
    }

    /// Explicitly checks a channel gate before any operation. Zero writes occur on denial.
    pub fn check_channel_gate(&self, channel: Channel) -> Result<(), StoreError> {
        self.flags.require_channel(channel)?;
        Ok(())
    }

    fn record_write(
        &self,
        inner: &mut StoreInner,
        event_type: &str,
        actor: &str,
        detail: String,
        now: DateTime<Utc>,
    ) {
        self.downstream_write_count.fetch_add(1, Ordering::SeqCst);
        inner.audit_log.push(AuditEvent {
            id: Uuid::new_v4(),
            event_type: event_type.to_string(),
            actor: actor.to_string(),
            detail,
            occurred_at: now,
        });
    }

    // --- Identity: FPO-assisted onboarding without OTP ---

    pub fn fpo_onboard_account(
        &self,
        req: FpoAssistedOnboardingRequest,
        now: DateTime<Utc>,
    ) -> Result<Account, StoreError> {
        self.flags.require_channel(req.channel)?;
        if req.farmer_display_name.trim().is_empty()
            || req.fpo_associate_id.trim().is_empty()
            || req.external_subject_id.trim().is_empty()
        {
            return Err(IdentityError::InvalidInput.into());
        }

        let mut inner = self.inner.write().unwrap();
        let subject_key = (req.channel, req.external_subject_id.clone());
        if inner.channel_subject_index.contains_key(&subject_key) {
            return Err(IdentityError::DuplicateChannelSubject.into());
        }

        let account_id = Uuid::new_v4();
        let account = Account {
            id: account_id,
            display_name: req.farmer_display_name,
            village_code: req.village_code,
            preferred_locale: req.preferred_locale,
            shared_phone: req.shared_phone,
            verification_status: AccountVerificationStatus::FpoAssistedPendingConfirmation,
            created_by_fpo_associate_id: Some(req.fpo_associate_id.clone()),
            readback_confirmed_by_farmer: false,
            channel_links: vec![ChannelIdentityLink {
                channel: req.channel,
                external_subject_id: req.external_subject_id,
                verified_by_fpo_associate_id: req.fpo_associate_id.clone(),
                verified_at: now,
            }],
            created_at: now,
            verified_at: None,
        };

        inner.channel_subject_index.insert(subject_key, account_id);
        inner.accounts.insert(account_id, account.clone());
        self.record_write(
            &mut inner,
            "identity.fpo_onboarded",
            &req.fpo_associate_id,
            format!("Created FPO-assisted account {account_id} without OTP"),
            now,
        );
        Ok(account)
    }

    pub fn fpo_verify_account(
        &self,
        account_id: Uuid,
        req: FpoVerificationConfirmation,
        now: DateTime<Utc>,
    ) -> Result<Account, StoreError> {
        if !req.farmer_readback_confirmed {
            return Err(IdentityError::ReadbackRequired.into());
        }
        let mut inner = self.inner.write().unwrap();
        let account = inner
            .accounts
            .get_mut(&account_id)
            .ok_or(IdentityError::AccountNotFound(account_id))?;

        account.verification_status = AccountVerificationStatus::FpoAssistedVerified;
        account.readback_confirmed_by_farmer = true;
        account.verified_at = Some(now);
        let updated = account.clone();

        self.record_write(
            &mut inner,
            "identity.fpo_verified",
            &req.fpo_associate_id,
            format!(
                "Verified account {account_id} via FPO readback: {}",
                req.verification_note
            ),
            now,
        );
        Ok(updated)
    }

    // --- Yantra (Machinery) ---

    pub fn create_machine_quote(
        &self,
        req: CreateMachineQuoteRequest,
        now: DateTime<Utc>,
    ) -> Result<MachineQuote, StoreError> {
        self.flags.require_vertical(Vertical::Yantra)?;
        let provider = self
            .supply
            .find_verified_machinery(&req.provider_id, now)
            .ok_or_else(|| YantraError::ProviderNotEligible(req.provider_id.clone()))?;

        let quote = build_machine_quote(provider, &req, now)?;
        let mut inner = self.inner.write().unwrap();
        inner.machine_quotes.insert(quote.id, quote.clone());
        self.record_write(
            &mut inner,
            "yantra.quote_created",
            &provider.id,
            format!("Quote {} created for {} paise", quote.id, quote.total_paise),
            now,
        );
        Ok(quote)
    }

    pub fn confirm_machine_quote(
        &self,
        quote_id: Uuid,
        req: ConfirmMachineQuoteRequest,
        now: DateTime<Utc>,
    ) -> Result<MachineBooking, StoreError> {
        self.flags.require_vertical(Vertical::Yantra)?;
        let mut inner = self.inner.write().unwrap();

        let fingerprint = format!(
            "{}:{}:{}:{}",
            quote_id, req.expected_revision, req.terms_hash, req.acknowledged_total_paise
        );
        let idem_key = (req.farmer_account_id, req.idempotency_key.clone());
        if let Some((prev_fp, existing_booking_id)) = inner.machine_idempotency.get(&idem_key) {
            if prev_fp == &fingerprint {
                if let Some(booking) = inner.machine_bookings.get(existing_booking_id) {
                    return Ok(booking.clone());
                }
            } else {
                return Err(YantraError::IdempotencyKeyReused.into());
            }
        }

        let quote = inner
            .machine_quotes
            .get(&quote_id)
            .cloned()
            .ok_or(YantraError::QuoteNotFound(quote_id))?;

        if quote.expires_at <= now {
            return Err(YantraError::QuoteExpired.into());
        }
        if quote.revision != req.expected_revision
            || quote.terms_hash != req.terms_hash
            || quote.total_paise != req.acknowledged_total_paise
        {
            return Err(YantraError::TermsMismatch.into());
        }

        // Expire any stale holds before checking overlaps (Buildbook:L115).
        for claim in &mut inner.machine_claims {
            if claim.state == MachineClaimState::Held {
                if let Some(exp) = claim.expires_at {
                    if exp <= now {
                        claim.state = MachineClaimState::Expired;
                    }
                }
            }
        }

        let occupied_end = quote.end + Duration::minutes(quote.travel_buffer_minutes);
        let conflict = inner.machine_claims.iter().any(|c| {
            c.machine_id == quote.asset_id
                && c.state.is_active()
                && c.overlaps(quote.start, occupied_end)
        });
        if conflict {
            return Err(YantraError::SlotConflict.into());
        }

        let booking_id = Uuid::new_v4();
        let claim_id = Uuid::new_v4();
        inner.machine_claims.push(MachineClaim {
            id: claim_id,
            machine_id: quote.asset_id.clone(),
            booking_id: Some(booking_id),
            start: quote.start,
            end: occupied_end,
            state: MachineClaimState::Held,
            expires_at: Some(now + Duration::minutes(30)),
        });

        let booking = MachineBooking {
            id: booking_id,
            quote_id: quote.id,
            claim_id,
            farmer_account_id: req.farmer_account_id,
            provider_id: quote.provider_id.clone(),
            operation: quote.operation.clone(),
            plot_label: quote.plot_label.clone(),
            start: quote.start,
            end: quote.end,
            total_paise: quote.total_paise,
            status: BookingStatus::AwaitingProvider,
            provider_confirmed: false,
            consent_id: req.consent_id,
            version: 1,
            farmer_completed_ack: false,
            provider_completed_ack: false,
            breakdown_reason: None,
            created_at: now,
        };

        inner.machine_bookings.insert(booking_id, booking.clone());
        inner
            .machine_idempotency
            .insert(idem_key, (fingerprint, booking_id));
        self.record_write(
            &mut inner,
            "yantra.booking_held",
            &req.farmer_account_id.to_string(),
            format!(
                "Booking {booking_id} held for provider {}",
                quote.provider_id
            ),
            now,
        );
        Ok(booking)
    }

    pub fn accept_machine_booking(
        &self,
        booking_id: Uuid,
        provider_id: &str,
        now: DateTime<Utc>,
    ) -> Result<MachineBooking, StoreError> {
        self.flags.require_vertical(Vertical::Yantra)?;
        let mut inner = self.inner.write().unwrap();

        let (claim_id, status_ok, provider_matches) = {
            let b = inner
                .machine_bookings
                .get(&booking_id)
                .ok_or(YantraError::BookingNotFound(booking_id))?;
            (
                b.claim_id,
                b.status == BookingStatus::AwaitingProvider,
                b.provider_id == provider_id,
            )
        };
        if !status_ok || !provider_matches {
            return Err(YantraError::InvalidTransition.into());
        }

        if let Some(claim) = inner.machine_claims.iter_mut().find(|c| c.id == claim_id) {
            claim.state = MachineClaimState::Confirmed;
            claim.expires_at = None;
        }

        let booking = inner.machine_bookings.get_mut(&booking_id).unwrap();
        booking.status = BookingStatus::Confirmed;
        booking.provider_confirmed = true;
        booking.version += 1;
        let updated = booking.clone();

        self.record_write(
            &mut inner,
            "yantra.booking_accepted",
            provider_id,
            format!("Provider {provider_id} accepted booking {booking_id}"),
            now,
        );
        Ok(updated)
    }

    pub fn complete_machine_booking(
        &self,
        booking_id: Uuid,
        farmer_ack: bool,
        provider_ack: bool,
        now: DateTime<Utc>,
    ) -> Result<MachineBooking, StoreError> {
        self.flags.require_vertical(Vertical::Yantra)?;
        let mut inner = self.inner.write().unwrap();
        let booking = inner
            .machine_bookings
            .get_mut(&booking_id)
            .ok_or(YantraError::BookingNotFound(booking_id))?;
        if booking.status != BookingStatus::Confirmed {
            return Err(YantraError::InvalidTransition.into());
        }
        booking.farmer_completed_ack |= farmer_ack;
        booking.provider_completed_ack |= provider_ack;
        if booking.farmer_completed_ack && booking.provider_completed_ack {
            booking.status = BookingStatus::Completed;
        }
        booking.version += 1;
        let updated = booking.clone();

        self.record_write(
            &mut inner,
            "yantra.booking_completion_updated",
            "two_party",
            format!("Booking {booking_id} status={:?}", updated.status),
            now,
        );
        Ok(updated)
    }

    pub fn list_machine_bookings(&self) -> Vec<MachineBooking> {
        self.inner
            .read()
            .unwrap()
            .machine_bookings
            .values()
            .cloned()
            .collect()
    }

    // --- Mazdoor (Labour) ---

    pub fn create_labour_quote(
        &self,
        req: CreateLabourQuoteRequest,
        now: DateTime<Utc>,
    ) -> Result<LabourQuote, StoreError> {
        self.flags.require_vertical(Vertical::Mazdoor)?;
        let crew = self
            .supply
            .find_verified_crew(&req.crew_id, now)
            .ok_or_else(|| MazdoorError::CrewNotEligible(req.crew_id.clone()))?;

        let quote = build_labour_quote(crew, &req, now)?;
        let mut inner = self.inner.write().unwrap();
        inner.labour_quotes.insert(quote.id, quote.clone());
        self.record_write(
            &mut inner,
            "mazdoor.quote_created",
            &crew.id,
            format!(
                "Labour quote {} created for {} paise",
                quote.id, quote.total_paise
            ),
            now,
        );
        Ok(quote)
    }

    pub fn confirm_labour_quote(
        &self,
        quote_id: Uuid,
        req: ConfirmLabourQuoteRequest,
        now: DateTime<Utc>,
    ) -> Result<LabourBooking, StoreError> {
        self.flags.require_vertical(Vertical::Mazdoor)?;
        let mut inner = self.inner.write().unwrap();

        let fingerprint = format!(
            "{}:{}:{}:{}",
            quote_id, req.expected_revision, req.terms_hash, req.acknowledged_total_paise
        );
        let idem_key = (req.farmer_account_id, req.idempotency_key.clone());
        if let Some((prev_fp, existing_booking_id)) = inner.labour_idempotency.get(&idem_key) {
            if prev_fp == &fingerprint {
                if let Some(booking) = inner.labour_bookings.get(existing_booking_id) {
                    return Ok(booking.clone());
                }
            } else {
                return Err(MazdoorError::IdempotencyKeyReused.into());
            }
        }

        let quote = inner
            .labour_quotes
            .get(&quote_id)
            .cloned()
            .ok_or(MazdoorError::QuoteNotFound(quote_id))?;

        if quote.expires_at <= now {
            return Err(MazdoorError::QuoteExpired.into());
        }
        if quote.revision != req.expected_revision
            || quote.terms_hash != req.terms_hash
            || quote.total_paise != req.acknowledged_total_paise
        {
            return Err(MazdoorError::TermsMismatch.into());
        }

        let crew = self
            .supply
            .find_verified_crew(&quote.crew_id, now)
            .ok_or_else(|| MazdoorError::CrewNotEligible(quote.crew_id.clone()))?;

        let slot = inner
            .crew_slots
            .entry((quote.crew_id.clone(), quote.work_date))
            .or_insert_with(|| CrewCapacitySlot {
                crew_id: quote.crew_id.clone(),
                work_date: quote.work_date,
                capacity: crew.adult_worker_capacity,
                reserved: 0,
            });
        slot.try_reserve(quote.worker_count)?;

        let booking_id = Uuid::new_v4();
        let booking = LabourBooking {
            id: booking_id,
            quote_id: quote.id,
            farmer_account_id: req.farmer_account_id,
            crew_id: quote.crew_id.clone(),
            operation: quote.operation.clone(),
            plot_label: quote.plot_label.clone(),
            work_date: quote.work_date,
            worker_count: quote.worker_count,
            total_paise: quote.total_paise,
            status: BookingStatus::AwaitingProvider,
            provider_confirmed: false,
            allocation_released: false,
            consent_id: req.consent_id,
            version: 1,
            farmer_completed_ack: false,
            provider_completed_ack: false,
            created_at: now,
        };

        inner.labour_bookings.insert(booking_id, booking.clone());
        inner
            .labour_idempotency
            .insert(idem_key, (fingerprint, booking_id));
        self.record_write(
            &mut inner,
            "mazdoor.booking_held",
            &req.farmer_account_id.to_string(),
            format!(
                "Labour booking {booking_id} reserved {} workers on {}",
                quote.worker_count, quote.crew_id
            ),
            now,
        );
        Ok(booking)
    }

    pub fn accept_labour_booking(
        &self,
        booking_id: Uuid,
        crew_id: &str,
        now: DateTime<Utc>,
    ) -> Result<LabourBooking, StoreError> {
        self.flags.require_vertical(Vertical::Mazdoor)?;
        let mut inner = self.inner.write().unwrap();
        let booking = inner
            .labour_bookings
            .get_mut(&booking_id)
            .ok_or(MazdoorError::BookingNotFound(booking_id))?;
        if booking.status != BookingStatus::AwaitingProvider || booking.crew_id != crew_id {
            return Err(MazdoorError::InvalidTransition.into());
        }
        booking.status = BookingStatus::Confirmed;
        booking.provider_confirmed = true;
        booking.version += 1;
        let updated = booking.clone();

        self.record_write(
            &mut inner,
            "mazdoor.booking_accepted",
            crew_id,
            format!("Crew {crew_id} accepted booking {booking_id}"),
            now,
        );
        Ok(updated)
    }

    pub fn complete_labour_booking(
        &self,
        booking_id: Uuid,
        farmer_ack: bool,
        provider_ack: bool,
        now: DateTime<Utc>,
    ) -> Result<LabourBooking, StoreError> {
        self.flags.require_vertical(Vertical::Mazdoor)?;
        let mut inner = self.inner.write().unwrap();
        let booking = inner
            .labour_bookings
            .get_mut(&booking_id)
            .ok_or(MazdoorError::BookingNotFound(booking_id))?;
        if booking.status != BookingStatus::Confirmed {
            return Err(MazdoorError::InvalidTransition.into());
        }
        booking.farmer_completed_ack |= farmer_ack;
        booking.provider_completed_ack |= provider_ack;
        if booking.farmer_completed_ack && booking.provider_completed_ack {
            booking.status = BookingStatus::Completed;
        }
        booking.version += 1;
        let updated = booking.clone();

        self.record_write(
            &mut inner,
            "mazdoor.booking_completion_updated",
            "two_party",
            format!("Labour booking {booking_id} status={:?}", updated.status),
            now,
        );
        Ok(updated)
    }

    pub fn list_labour_bookings(&self) -> Vec<LabourBooking> {
        self.inner
            .read()
            .unwrap()
            .labour_bookings
            .values()
            .cloned()
            .collect()
    }

    // --- Mitti (Soil Health Card) ---

    pub fn submit_soil_report(
        &self,
        req: SubmitSoilCardRequest,
        now: DateTime<Utc>,
    ) -> Result<SoilHealthCardReport, StoreError> {
        self.flags.require_vertical(Vertical::Mitti)?;
        let report = SoilHealthCardReport::ingest(req, now);
        let mut inner = self.inner.write().unwrap();
        inner.soil_reports.insert(report.id, report.clone());
        self.record_write(
            &mut inner,
            "mitti.report_submitted",
            &report.farmer_account_id.to_string(),
            format!(
                "Soil report {} submitted status={:?} dose_abstained={}",
                report.id, report.status, report.dose_abstained
            ),
            now,
        );
        Ok(report)
    }

    pub fn get_soil_report(&self, report_id: Uuid) -> Result<SoilHealthCardReport, StoreError> {
        self.flags.require_vertical(Vertical::Mitti)?;
        self.inner
            .read()
            .unwrap()
            .soil_reports
            .get(&report_id)
            .cloned()
            .ok_or_else(|| MittiError::ReportNotFound(report_id).into())
    }

    pub fn review_soil_report(
        &self,
        report_id: Uuid,
        req: AgronomistReviewRequest,
        now: DateTime<Utc>,
    ) -> Result<SoilHealthCardReport, StoreError> {
        self.flags.require_vertical(Vertical::Mitti)?;
        let _agronomist = self
            .supply
            .find_verified_agronomist(&req.agronomist_id, now)
            .ok_or_else(|| MittiError::AgronomistNotEligible(req.agronomist_id.clone()))?;

        let mut inner = self.inner.write().unwrap();
        let report = inner
            .soil_reports
            .get_mut(&report_id)
            .ok_or(MittiError::ReportNotFound(report_id))?;
        let reviewer_id = req.agronomist_id.clone();
        report.apply_agronomist_review(req, now)?;
        let updated = report.clone();

        self.record_write(
            &mut inner,
            "mitti.report_reviewed",
            &reviewer_id,
            format!(
                "Soil report {report_id} reviewed by {reviewer_id} status={:?}",
                updated.status
            ),
            now,
        );
        Ok(updated)
    }

    pub fn list_soil_reports(&self) -> Vec<SoilHealthCardReport> {
        self.inner
            .read()
            .unwrap()
            .soil_reports
            .values()
            .cloned()
            .collect()
    }

    // --- Settlement: Cash acknowledgement & manual FPO reconciliation ---

    pub fn record_cash_acknowledgement(
        &self,
        req: RecordCashAckRequest,
        now: DateTime<Utc>,
    ) -> Result<CashAcknowledgement, StoreError> {
        let ack = CashAcknowledgement::create(req, now)?;
        let mut inner = self.inner.write().unwrap();
        inner.cash_acks.insert(ack.id, ack.clone());
        self.record_write(
            &mut inner,
            "settlement.cash_acknowledged",
            &ack.farmer_account_id.to_string(),
            format!(
                "Cash ack {} for {} paise recorded (receipt={})",
                ack.id, ack.amount_paise, ack.receipt_ref
            ),
            now,
        );
        Ok(ack)
    }

    pub fn reconcile_cash_acknowledgement(
        &self,
        req: FpoReconcileRequest,
        now: DateTime<Utc>,
    ) -> Result<CashAcknowledgement, StoreError> {
        let mut inner = self.inner.write().unwrap();
        let ack = inner
            .cash_acks
            .get_mut(&req.cash_ack_id)
            .ok_or(SettlementError::NotFound(req.cash_ack_id))?;
        ack.reconcile(req.fpo_coordinator_id.clone(), req.reconciliation_note, now)?;
        let updated = ack.clone();
        self.record_write(
            &mut inner,
            "settlement.fpo_reconciled",
            &req.fpo_coordinator_id,
            format!("Cash ack {} reconciled by FPO", req.cash_ack_id),
            now,
        );
        Ok(updated)
    }

    pub fn list_cash_acknowledgements(&self) -> Vec<CashAcknowledgement> {
        self.inner
            .read()
            .unwrap()
            .cash_acks
            .values()
            .cloned()
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gated_verticals_and_channels_cause_zero_downstream_writes() {
        let now = Utc::now();
        let store = PilotStore::new_pilot_launch(now);
        assert_eq!(store.downstream_write_count(), 0);

        for v in [Vertical::Beej, Vertical::Bhandar, Vertical::Finance] {
            assert!(store.check_vertical_gate(v).is_err());
        }
        for c in [Channel::WhatsApp, Channel::Arattai] {
            assert!(store.check_channel_gate(c).is_err());
        }
        assert_eq!(store.downstream_write_count(), 0);
        assert!(store.audit_events().is_empty());
    }

    #[test]
    fn concurrent_crew_capacity_never_overbooks() {
        let now = Utc::now();
        let store = PilotStore::new_pilot_launch(now);
        let work_date = NaiveDate::from_ymd_opt(2027, 1, 2).unwrap();

        let q1 = store
            .create_labour_quote(
                CreateLabourQuoteRequest {
                    crew_id: "crew_khed_01".to_string(),
                    operation: "MANUAL_CLEANUP".to_string(),
                    plot_label: "East field".to_string(),
                    work_date,
                    worker_count: 4,
                },
                now,
            )
            .unwrap();
        let q2 = store
            .create_labour_quote(
                CreateLabourQuoteRequest {
                    crew_id: "crew_khed_01".to_string(),
                    operation: "MANUAL_CLEANUP".to_string(),
                    plot_label: "West field".to_string(),
                    work_date,
                    worker_count: 4,
                },
                now,
            )
            .unwrap();

        let farmer1 = Uuid::new_v4();
        let farmer2 = Uuid::new_v4();

        // First request for 4 workers (out of 6) succeeds.
        store
            .confirm_labour_quote(
                q1.id,
                ConfirmLabourQuoteRequest {
                    farmer_account_id: farmer1,
                    expected_revision: 1,
                    terms_hash: q1.terms_hash,
                    acknowledged_total_paise: q1.total_paise,
                    consent_id: "consent_1".to_string(),
                    idempotency_key: "idem_1".to_string(),
                },
                now,
            )
            .unwrap();

        // Second request for 4 workers on same crew + date fails (only 2 remaining).
        let err = store
            .confirm_labour_quote(
                q2.id,
                ConfirmLabourQuoteRequest {
                    farmer_account_id: farmer2,
                    expected_revision: 1,
                    terms_hash: q2.terms_hash,
                    acknowledged_total_paise: q2.total_paise,
                    consent_id: "consent_2".to_string(),
                    idempotency_key: "idem_2".to_string(),
                },
                now,
            )
            .unwrap_err();
        assert!(matches!(
            err,
            StoreError::Mazdoor(MazdoorError::InsufficientCapacity {
                requested: 4,
                available: 2
            })
        ));
    }

    #[test]
    fn machine_slot_lock_blocks_overlapping_buffer() {
        let now = Utc::now();
        let store = PilotStore::new_pilot_launch(now);
        let start1 = now + Duration::hours(4);

        let q1 = store
            .create_machine_quote(
                CreateMachineQuoteRequest {
                    provider_id: "machine_khed_01".to_string(),
                    operation: "ROTAVATOR".to_string(),
                    plot_label: "East field".to_string(),
                    start: start1,
                    hours: 2,
                },
                now,
            )
            .unwrap();
        // Starts 15 minutes after q1 ends, violating the 30-minute travel buffer.
        let q2 = store
            .create_machine_quote(
                CreateMachineQuoteRequest {
                    provider_id: "machine_khed_01".to_string(),
                    operation: "ROTAVATOR".to_string(),
                    plot_label: "North field".to_string(),
                    start: start1 + Duration::minutes(135),
                    hours: 2,
                },
                now,
            )
            .unwrap();

        let farmer = Uuid::new_v4();
        store
            .confirm_machine_quote(
                q1.id,
                ConfirmMachineQuoteRequest {
                    farmer_account_id: farmer,
                    expected_revision: 1,
                    terms_hash: q1.terms_hash,
                    acknowledged_total_paise: q1.total_paise,
                    consent_id: "c1".to_string(),
                    idempotency_key: "k1".to_string(),
                },
                now,
            )
            .unwrap();

        let err = store
            .confirm_machine_quote(
                q2.id,
                ConfirmMachineQuoteRequest {
                    farmer_account_id: farmer,
                    expected_revision: 1,
                    terms_hash: q2.terms_hash,
                    acknowledged_total_paise: q2.total_paise,
                    consent_id: "c2".to_string(),
                    idempotency_key: "k2".to_string(),
                },
                now,
            )
            .unwrap_err();
        assert!(matches!(err, StoreError::Yantra(YantraError::SlotConflict)));
    }

    #[test]
    fn production_validator_rejects_sandbox_only_fixture() {
        let fixture = serde_json::json!({
            "fixture_id": "KR-GOLDEN-001",
            "sandbox_only": true
        });
        assert!(matches!(
            PilotStore::validate_production_payload(&fixture),
            Err(StoreError::SandboxFixtureRefused)
        ));
    }
}
