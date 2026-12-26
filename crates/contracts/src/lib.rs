use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fmt;
use uuid::Uuid;

/// All eight external connectors defined in KhetRaah_Engineering_Buildbook_v2.0.md:L349-L358.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ConnectorId {
    FarmsChc,
    SoilCard,
    SathiSeed,
    WdraWarehouse,
    RegulatedLender,
    Psp,
    Otp,
    WeatherRouting,
}

impl ConnectorId {
    pub const ALL: [ConnectorId; 8] = [
        ConnectorId::FarmsChc,
        ConnectorId::SoilCard,
        ConnectorId::SathiSeed,
        ConnectorId::WdraWarehouse,
        ConnectorId::RegulatedLender,
        ConnectorId::Psp,
        ConnectorId::Otp,
        ConnectorId::WeatherRouting,
    ];

    pub fn display_name(&self) -> &'static str {
        match self {
            ConnectorId::FarmsChc => "FARMS / Custom Hiring Centre",
            ConnectorId::SoilCard => "Soil Health Card / Agronomy",
            ConnectorId::SathiSeed => "SATHI Seed Traceability",
            ConnectorId::WdraWarehouse => "WDRA Warehouse / e-NWR",
            ConnectorId::RegulatedLender => "Regulated Lender Referral",
            ConnectorId::Psp => "Payment Service Provider (PSP)",
            ConnectorId::Otp => "OTP Identity Verification",
            ConnectorId::WeatherRouting => "Weather & Routing",
        }
    }
}

impl fmt::Display for ConnectorId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let s = match self {
            ConnectorId::FarmsChc => "farms_chc",
            ConnectorId::SoilCard => "soil_card",
            ConnectorId::SathiSeed => "sathi_seed",
            ConnectorId::WdraWarehouse => "wdra_warehouse",
            ConnectorId::RegulatedLender => "regulated_lender",
            ConnectorId::Psp => "psp",
            ConnectorId::Otp => "otp",
            ConnectorId::WeatherRouting => "weather_routing",
        };
        f.write_str(s)
    }
}

/// Messaging and application channels governed by the ChannelAdapter trait.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ChannelId {
    Pwa,
    Telegram,
    #[serde(rename = "whatsapp")]
    WhatsApp,
    Arattai,
}

impl ChannelId {
    pub const ALL: [ChannelId; 4] = [
        ChannelId::Pwa,
        ChannelId::Telegram,
        ChannelId::WhatsApp,
        ChannelId::Arattai,
    ];

    pub fn display_name(&self) -> &'static str {
        match self {
            ChannelId::Pwa => "KhetRaah PWA",
            ChannelId::Telegram => "Telegram Bot",
            ChannelId::WhatsApp => "WhatsApp Business",
            ChannelId::Arattai => "Arattai Business",
        }
    }
}

impl fmt::Display for ChannelId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let s = match self {
            ChannelId::Pwa => "pwa",
            ChannelId::Telegram => "telegram",
            ChannelId::WhatsApp => "whatsapp",
            ChannelId::Arattai => "arattai",
        };
        f.write_str(s)
    }
}

/// Explicit connector/channel operating modes (KhetRaah_Product_PRD_v2.0.md:L415).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ConnectorMode {
    Production,
    CertifiedSandbox,
    ManualFallback,
}

impl fmt::Display for ConnectorMode {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let s = match self {
            ConnectorMode::Production => "PRODUCTION",
            ConnectorMode::CertifiedSandbox => "CERTIFIED_SANDBOX",
            ConnectorMode::ManualFallback => "MANUAL_FALLBACK",
        };
        f.write_str(s)
    }
}

/// Individual sign-off record for dual-control governance.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SignOff {
    pub approver_id: String,
    pub signed_at: DateTime<Utc>,
    pub reason: String,
}

/// Recorded partner approval artifact + dual sign-off + contract test verification.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ApprovalRecord {
    pub approval_reference: String,
    pub compliance_signoff: SignOff,
    pub engineering_signoff: SignOff,
    pub contract_tests_passed: bool,
    pub contract_test_run_id: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ConnectorCapability {
    pub mode: ConnectorMode,
    pub approval: Option<ApprovalRecord>,
    pub fallback_reason: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ChannelCapabilityConfig {
    pub mode: ConnectorMode,
    pub allowed_regions: Vec<String>,
    pub allowed_accounts: Vec<String>,
    /// Service window duration in hours (e.g., 24 for WhatsApp, 48 for Arattai, None for PWA/Telegram).
    pub service_window_hours: Option<u32>,
    pub ai_primary_use_eligibility_approved: bool,
    pub templates_approved: bool,
    pub service_window_policy_verified: bool,
    pub approval: Option<ApprovalRecord>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ClusterCapabilities {
    pub cluster_id: String,
    pub region: String,
    pub updated_at: DateTime<Utc>,
    pub connectors: BTreeMap<ConnectorId, ConnectorCapability>,
    pub channels: BTreeMap<ChannelId, ChannelCapabilityConfig>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum CapabilityTarget {
    Connector { connector: ConnectorId },
    Channel { channel: ChannelId },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PromotionRequest {
    pub cluster_id: String,
    pub target: CapabilityTarget,
    pub target_mode: ConnectorMode,
    pub approval: Option<ApprovalRecord>,
    /// Optional channel-specific gating updates when promoting a channel.
    #[serde(default)]
    pub allowed_regions: Vec<String>,
    #[serde(default)]
    pub allowed_accounts: Vec<String>,
    #[serde(default)]
    pub ai_primary_use_eligibility_approved: bool,
    #[serde(default)]
    pub templates_approved: bool,
    #[serde(default)]
    pub service_window_policy_verified: bool,
    pub reason: String,
}

/// Explicit source provenance surfaced on every farmer and FPO screen.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ProvenanceEnvelope {
    pub connector: ConnectorId,
    pub mode: ConnectorMode,
    pub source_status: String,
    pub plain_language_status: String,
    pub verified_badge: bool,
    pub verification_label: String,
    pub source_name: String,
    pub freshness_timestamp: DateTime<Utc>,
    pub next_manual_action: String,
    pub ticket_id: Option<Uuid>,
}

/// Service verticals across KhetRaah.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ServiceVertical {
    YantraMachinery,
    MazdoorLabour,
    MittiSoil,
    BeejSeed,
    BhandarWarehouse,
    BhandarFinance,
}

impl fmt::Display for ServiceVertical {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let s = match self {
            ServiceVertical::YantraMachinery => "Yantra (Machinery)",
            ServiceVertical::MazdoorLabour => "Mazdoor (Labour)",
            ServiceVertical::MittiSoil => "Mitti (Soil Card)",
            ServiceVertical::BeejSeed => "Beej (Seed Check)",
            ServiceVertical::BhandarWarehouse => "Bhandar (Warehouse)",
            ServiceVertical::BhandarFinance => "Bhandar (Finance)",
        };
        f.write_str(s)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum TicketStatus {
    Open,
    Assigned,
    InReview,
    Resolved,
    Escalated,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AuditEntry {
    pub timestamp: DateTime<Utc>,
    pub actor_id: String,
    pub action: String,
    pub details: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FpoTicket {
    pub id: Uuid,
    pub cluster_id: String,
    pub vertical: ServiceVertical,
    pub farmer_id: String,
    pub channel: ChannelId,
    pub summary: String,
    pub status: TicketStatus,
    pub status_label: String,
    pub assigned_to: Option<String>,
    pub resolution_note: Option<String>,
    pub provenance: ProvenanceEnvelope,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
    pub audit_trail: Vec<AuditEntry>,
}

// --- Vertical workflow request / response DTOs ---

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MachineryRequest {
    pub cluster_id: String,
    pub farmer_id: String,
    pub channel: ChannelId,
    pub operation: String,
    pub plot_area_literal: String,
    pub desired_window: String,
    pub local_contracted_provider: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MachineryResponse {
    pub request_id: Uuid,
    pub booking_state: String,
    pub partner_confirmation_required: bool,
    pub routed_provider: String,
    pub provenance: ProvenanceEnvelope,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LabourRequest {
    pub cluster_id: String,
    pub farmer_id: String,
    pub channel: ChannelId,
    pub task: String,
    pub worker_count: u32,
    pub shift_window: String,
    pub daily_wage_paise: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LabourResponse {
    pub request_id: Uuid,
    pub booking_state: String,
    pub worker_count: u32,
    pub estimated_wage_total_paise: i64,
    pub partner_confirmation_required: bool,
    pub provenance: ProvenanceEnvelope,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SoilReviewRequest {
    pub cluster_id: String,
    pub farmer_id: String,
    pub channel: ChannelId,
    pub plot_label: String,
    pub crop_declared: String,
    pub phosphorus_literal: String,
    pub phosphorus_unit: Option<String>,
    pub nitrogen_label: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SoilReviewResponse {
    pub request_id: Uuid,
    pub review_state: String,
    pub dosage_prescribed: bool,
    pub preserved_phosphorus_literal: String,
    pub preserved_phosphorus_unit: Option<String>,
    pub provenance: ProvenanceEnvelope,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SeedCheckRequest {
    pub cluster_id: String,
    pub farmer_id: String,
    pub channel: ChannelId,
    pub lot_label: String,
    pub variety_label: String,
    pub raw_qr_payload: Option<String>,
    pub declared_germination_percent: Option<u8>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SeedCheckResponse {
    pub request_id: Uuid,
    pub seed_state: String,
    pub physical_authenticity: String,
    pub positive_verification_badge: bool,
    pub qr_treated_as_plain_data: bool,
    pub untrusted_payload_neutralized: bool,
    pub sanitized_qr_data: Option<String>,
    pub provenance: ProvenanceEnvelope,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct WarehouseInquiryRequest {
    pub cluster_id: String,
    pub farmer_id: String,
    pub channel: ChannelId,
    pub commodity: String,
    pub declared_quantity_value: u64,
    pub declared_quantity_unit: String,
    pub storage_duration_days: u32,
    pub request_finance_referral: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct WarehouseInquiryResponse {
    pub request_id: Uuid,
    pub intake_state: String,
    pub declared_quantity_literal: String,
    pub normalized_kg: Option<u64>,
    pub receipt_issued: bool,
    pub finance_referral_status: String,
    pub provenance: ProvenanceEnvelope,
}
