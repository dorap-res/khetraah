use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use utoipa::ToSchema;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ActorKind {
    Farmer,
    Provider,
    Ops,
    Reviewer,
    System,
    AiProposal,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
pub struct ActorRef {
    pub kind: ActorKind,
    #[serde(rename = "ref")]
    pub actor_ref: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum AggregateType {
    Identity,
    Consent,
    Plan,
    Task,
    Quote,
    Booking,
    Provider,
    Capacity,
    Batch,
    Soil,
    Seed,
    Warehouse,
    Receipt,
    Finance,
    Payment,
    Support,
    Media,
    Source,
    Notification,
}

/// Complete canonical event catalog from Buildbook Section 5 (44 event types).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize, ToSchema)]
pub enum EventType {
    #[serde(rename = "identity.linked")]
    IdentityLinked,
    #[serde(rename = "identity.revoked")]
    IdentityRevoked,

    #[serde(rename = "consent.granted")]
    ConsentGranted,
    #[serde(rename = "consent.withdrawn")]
    ConsentWithdrawn,

    #[serde(rename = "plan.proposed")]
    PlanProposed,
    #[serde(rename = "plan.revised")]
    PlanRevised,

    #[serde(rename = "task.validated")]
    TaskValidated,

    #[serde(rename = "quote.created")]
    QuoteCreated,
    #[serde(rename = "quote.expired")]
    QuoteExpired,

    #[serde(rename = "booking.held")]
    BookingHeld,
    #[serde(rename = "booking.accepted")]
    BookingAccepted,
    #[serde(rename = "booking.declined")]
    BookingDeclined,
    #[serde(rename = "booking.expired")]
    BookingExpired,
    #[serde(rename = "booking.cancelled")]
    BookingCancelled,
    #[serde(rename = "booking.arrived")]
    BookingArrived,
    #[serde(rename = "booking.completion_submitted")]
    BookingCompletionSubmitted,
    #[serde(rename = "booking.completed")]
    BookingCompleted,
    #[serde(rename = "booking.disputed")]
    BookingDisputed,

    #[serde(rename = "provider.breakdown_reported")]
    ProviderBreakdownReported,

    #[serde(rename = "capacity.released")]
    CapacityReleased,

    #[serde(rename = "batch.proposed")]
    BatchProposed,
    #[serde(rename = "batch.member_confirmed")]
    BatchMemberConfirmed,

    #[serde(rename = "soil.extracted")]
    SoilExtracted,
    #[serde(rename = "soil.corrected")]
    SoilCorrected,
    #[serde(rename = "soil.reviewed")]
    SoilReviewed,

    #[serde(rename = "seed.lookup_completed")]
    SeedLookupCompleted,
    #[serde(rename = "seed.source_unavailable")]
    SeedSourceUnavailable,

    #[serde(rename = "warehouse.intake_accepted")]
    WarehouseIntakeAccepted,
    #[serde(rename = "warehouse.deposit_verified")]
    WarehouseDepositVerified,

    #[serde(rename = "receipt.status_verified")]
    ReceiptStatusVerified,

    #[serde(rename = "finance.referral_requested")]
    FinanceReferralRequested,
    #[serde(rename = "finance.referral_submitted")]
    FinanceReferralSubmitted,
    #[serde(rename = "finance.referral_status_received")]
    FinanceReferralStatusReceived,
    #[serde(rename = "finance.referral_withdraw_requested")]
    FinanceReferralWithdrawRequested,

    #[serde(rename = "payment.paid")]
    PaymentPaid,
    #[serde(rename = "payment.refunded")]
    PaymentRefunded,
    #[serde(rename = "payment.reconciled")]
    PaymentReconciled,

    #[serde(rename = "support.opened")]
    SupportOpened,
    #[serde(rename = "support.resolved")]
    SupportResolved,
    #[serde(rename = "support.appealed")]
    SupportAppealed,

    #[serde(rename = "media.quarantined")]
    MediaQuarantined,
    #[serde(rename = "media.scanned")]
    MediaScanned,
    #[serde(rename = "media.deleted")]
    MediaDeleted,

    #[serde(rename = "source.published")]
    SourcePublished,
    #[serde(rename = "source.revoked")]
    SourceRevoked,

    #[serde(rename = "notification.sent")]
    NotificationSent,
    #[serde(rename = "notification.failed")]
    NotificationFailed,
    #[serde(rename = "notification.delivered")]
    NotificationDelivered,
}

impl EventType {
    /// All 48 canonical event types defined in Buildbook Section 5.
    pub const ALL: &'static [Self] = &[
        Self::IdentityLinked,
        Self::IdentityRevoked,
        Self::ConsentGranted,
        Self::ConsentWithdrawn,
        Self::PlanProposed,
        Self::PlanRevised,
        Self::TaskValidated,
        Self::QuoteCreated,
        Self::QuoteExpired,
        Self::BookingHeld,
        Self::BookingAccepted,
        Self::BookingDeclined,
        Self::BookingExpired,
        Self::BookingCancelled,
        Self::BookingArrived,
        Self::BookingCompletionSubmitted,
        Self::BookingCompleted,
        Self::BookingDisputed,
        Self::ProviderBreakdownReported,
        Self::CapacityReleased,
        Self::BatchProposed,
        Self::BatchMemberConfirmed,
        Self::SoilExtracted,
        Self::SoilCorrected,
        Self::SoilReviewed,
        Self::SeedLookupCompleted,
        Self::SeedSourceUnavailable,
        Self::WarehouseIntakeAccepted,
        Self::WarehouseDepositVerified,
        Self::ReceiptStatusVerified,
        Self::FinanceReferralRequested,
        Self::FinanceReferralSubmitted,
        Self::FinanceReferralStatusReceived,
        Self::FinanceReferralWithdrawRequested,
        Self::PaymentPaid,
        Self::PaymentRefunded,
        Self::PaymentReconciled,
        Self::SupportOpened,
        Self::SupportResolved,
        Self::SupportAppealed,
        Self::MediaQuarantined,
        Self::MediaScanned,
        Self::MediaDeleted,
        Self::SourcePublished,
        Self::SourceRevoked,
        Self::NotificationSent,
        Self::NotificationFailed,
        Self::NotificationDelivered,
    ];
}

/// Canonical event envelope per Buildbook Section 4.1 & Section 5.
/// Additive-only schema evolution (`schema_version >= 1`). No unnecessary PII or raw media.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
pub struct EventEnvelope<T = EventPayload> {
    pub event_id: String,
    pub event_type: EventType,
    pub aggregate_type: AggregateType,
    pub aggregate_id: String,
    pub aggregate_version: i64,
    pub occurred_at: DateTime<Utc>,
    #[serde(default = "default_producer")]
    pub producer: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tenant_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub account_id: Option<String>,
    pub actor: ActorRef,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub trace_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub correlation_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub causation_id: Option<String>,
    pub schema_version: u32,
    pub payload: T,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub evidence_refs: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub consent_refs: Vec<String>,
}

fn default_producer() -> String {
    "khetraah-core".to_string()
}

/// Typed event payload variants (untagged for forward-compatible JSON matching Buildbook Section 4.1).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize, ToSchema)]
#[serde(untagged)]
pub enum EventPayload {
    ProviderBreakdown {
        reason: String,
        future_slot_released: bool,
    },
    BookingTransition {
        from_state: String,
        to_state: String,
        #[serde(skip_serializing_if = "Option::is_none")]
        total_paise: Option<i64>,
    },
    GenericStructured(serde_json::Value),
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn deserializes_buildbook_breakdown_event_example() {
        let raw = r#"{
            "event_id":"evt_demo_breakdown",
            "aggregate_type":"BOOKING",
            "aggregate_id":"booking_a",
            "aggregate_version":4,
            "event_type":"provider.breakdown_reported",
            "occurred_at":"2026-12-31T11:30:00Z",
            "actor":{"kind":"PROVIDER","ref":"provider_a"},
            "payload":{"reason":"MECHANICAL_FAILURE","future_slot_released":true},
            "correlation_id":"plan_demo_001",
            "schema_version":1
        }"#;

        let env: EventEnvelope = serde_json::from_str(raw).expect("valid breakdown event");
        assert_eq!(env.event_type, EventType::ProviderBreakdownReported);
        assert_eq!(env.aggregate_type, AggregateType::Booking);
        assert_eq!(env.aggregate_version, 4);
        assert_eq!(env.schema_version, 1);
        assert!(matches!(
            env.payload,
            EventPayload::ProviderBreakdown {
                future_slot_released: true,
                ..
            }
        ));

        let serialized = serde_json::to_string(&env).unwrap();
        let roundtrip: EventEnvelope = serde_json::from_str(&serialized).unwrap();
        assert_eq!(env, roundtrip);
    }

    #[test]
    fn all_canonical_event_types_roundtrip_in_envelope() {
        assert_eq!(EventType::ALL.len(), 48);
        for &event_type in EventType::ALL {
            let env = EventEnvelope {
                event_id: "01950000-0000-7000-8000-000000000001".to_string(),
                event_type,
                aggregate_type: AggregateType::Plan,
                aggregate_id: "01950000-0000-7000-8000-000000000002".to_string(),
                aggregate_version: 1,
                occurred_at: DateTime::parse_from_rfc3339("2026-12-28T03:30:00Z")
                    .unwrap()
                    .to_utc(),
                producer: "khetraah-core".to_string(),
                tenant_id: Some("tenant_demo".to_string()),
                account_id: Some("farmer_a_demo".to_string()),
                actor: ActorRef {
                    kind: ActorKind::System,
                    actor_ref: "worker".to_string(),
                },
                trace_id: Some("tr_test".to_string()),
                correlation_id: Some("plan_demo_001".to_string()),
                causation_id: None,
                schema_version: 1,
                payload: EventPayload::GenericStructured(serde_json::json!({"ok": true})),
                evidence_refs: vec![],
                consent_refs: vec![],
            };
            let json = serde_json::to_string(&env).unwrap();
            let decoded: EventEnvelope = serde_json::from_str(&json).unwrap();
            assert_eq!(decoded.event_type, event_type);
        }
    }
}
