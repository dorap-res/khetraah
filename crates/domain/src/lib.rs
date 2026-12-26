use chrono::{DateTime, Utc};
use khetraah_contracts::*;
use std::collections::HashMap;
use thiserror::Error;
use uuid::Uuid;

#[derive(Debug, Error, PartialEq, Eq)]
pub enum DomainError {
    #[error("validation error: {0}")]
    Validation(String),
    #[error("authorization / guardrail violation: {0}")]
    GuardrailViolation(String),
    #[error("AI invocation denied: {0}")]
    AiGateDenied(String),
    #[error("session AI cost cap exceeded: requested {requested_paise} paise, remaining {remaining_paise} paise")]
    SessionBudgetExceeded {
        requested_paise: Paise,
        remaining_paise: Paise,
    },
    #[error("conflict: {0}")]
    Conflict(String),
    #[error("not found: {0}")]
    NotFound(String),
}

// ---------------------------------------------------------------------------
// Deterministic Form-First Intake (Requirement 1)
// ---------------------------------------------------------------------------

/// Format centi-acres (e.g. 200 -> "2 acres", 150 -> "1.50 acres") without floats.
pub fn format_acres(area_acres_centi: u32) -> String {
    let whole = area_acres_centi / 100;
    let frac = area_acres_centi % 100;
    if frac == 0 {
        format!("{whole} acres")
    } else {
        format!("{whole}.{frac:02} acres")
    }
}

/// Convert centi-acres to approximate hectares string using exact integer arithmetic
/// (1 acre = 0.40468564224 ha, Buildbook Section 3.2).
pub fn format_hectares_from_centi_acres(area_acres_centi: u32) -> String {
    // ha * 100 (centi-ha) with half-up rounding:
    // acres = area_acres_centi / 100
    // ha_centi = round(area_acres_centi * ACRE_TO_HA_NUMERATOR / ACRE_TO_HA_DENOMINATOR)
    let numerator = (area_acres_centi as i128) * ACRE_TO_HA_NUMERATOR;
    let half = ACRE_TO_HA_DENOMINATOR / 2;
    let ha_centi = (numerator + half) / ACRE_TO_HA_DENOMINATOR;
    let whole = ha_centi / 100;
    let frac = ha_centi % 100;
    format!("~{whole}.{frac:02} ha")
}

/// Deterministic quote calculation in integer paise (no floating-point arithmetic, zero AI).
pub fn calculate_deterministic_quote(req: &StructuredIntakeRequest) -> Result<QuoteBreakdown, DomainError> {
    if req.quantity == 0 {
        return Err(DomainError::Validation("quantity must be at least 1".into()));
    }
    if req.area_acres_centi == 0 {
        return Err(DomainError::Validation("area must be greater than zero".into()));
    }
    if req.latest_finish <= req.preferred_window_start {
        return Err(DomainError::Validation(
            "latest_finish must be after preferred_window_start".into(),
        ));
    }
    if req.operation.trim().is_empty() {
        return Err(DomainError::Validation("operation is required".into()));
    }

    let (unit_label, rate_paise, transport_paise, platform_fee_paise, price_type): (
        &str,
        Paise,
        Paise,
        Paise,
        PriceType,
    ) = match req.service_kind {
            ServiceKind::Machinery => {
                let op = req.operation.to_uppercase();
                let rate = match op.as_str() {
                    "ROTAVATOR" => 102_500,   // INR 1,025 / hour (matches KR-001 golden fixture)
                    "CULTIVATOR" => 85_000,   // INR 850 / hour
                    "SEED_DRILL" => 95_000,   // INR 950 / hour
                    "HARVESTER" => 180_000,   // INR 1,800 / hour
                    _ => 100_000,             // INR 1,000 / hour standard
                };
                ("Equipment + operator", rate, 30_000, 5_000, PriceType::Estimate)
            }
            ServiceKind::Labour => {
                let op = req.operation.to_uppercase();
                let rate = match op.as_str() {
                    "MANUAL_CLEANUP" => 50_000, // INR 500 / worker-day (matches KR-001 golden fixture)
                    "WEEDING" => 45_000,        // INR 450 / worker-day
                    "HARVEST_CREW" => 55_000,   // INR 550 / worker-day
                    _ => 50_000,
                };
                ("Crew wage (protected)", rate, 20_000, 4_000, PriceType::Fixed)
            }
        };

    let subtotal_paise = rate_paise
        .checked_mul(req.quantity as i64)
        .ok_or_else(|| DomainError::Validation("quantity overflow".into()))?;
    let total_paise = subtotal_paise
        .checked_add(transport_paise)
        .and_then(|v| v.checked_add(platform_fee_paise))
        .ok_or_else(|| DomainError::Validation("total overflow".into()))?;

    let lines = vec![
        QuoteLine {
            label: unit_label.to_string(),
            rate_paise,
            quantity: req.quantity,
            basis: req.rate_basis,
            amount_paise: subtotal_paise,
        },
        QuoteLine {
            label: "Transport".to_string(),
            rate_paise: transport_paise,
            quantity: 1,
            basis: RateBasis::Fixed,
            amount_paise: transport_paise,
        },
        QuoteLine {
            label: "Platform service fee (provider-paid)".to_string(),
            rate_paise: platform_fee_paise,
            quantity: 1,
            basis: RateBasis::Fixed,
            amount_paise: platform_fee_paise,
        },
    ];

    Ok(QuoteBreakdown {
        quote_id: Uuid::new_v4(),
        price_type,
        lines,
        subtotal_paise,
        transport_paise,
        platform_fee_paise,
        total_paise,
        currency: "INR".to_string(),
    })
}

/// Process a structured form-first intake request purely in Rust (0 Python AI / STT / TTS calls).
pub fn build_structured_work_request(
    req: &StructuredIntakeRequest,
    now: DateTime<Utc>,
) -> Result<WorkRequestRecord, DomainError> {
    if req.idempotency_key.trim().is_empty() {
        return Err(DomainError::Validation("idempotency_key is required".into()));
    }
    let quote = calculate_deterministic_quote(req)?;
    let (intake_channel, state, farmer_confirmed) = if req.assisted_by_fpo_id.is_some() {
        // ID-02: FPO-assisted drafts ALWAYS require explicit farmer confirmation.
        (IntakeChannel::FpoAssisted, WorkOrderState::AwaitingFarmer, false)
    } else {
        (IntakeChannel::DeterministicForm, WorkOrderState::AwaitingProvider, true)
    };

    Ok(WorkRequestRecord {
        request_id: Uuid::new_v4(),
        cluster_id: req.cluster_id.clone(),
        farmer_id: req.farmer_id.clone(),
        plot_id: req.plot_id.clone(),
        plot_label: req.plot_label.clone(),
        area_acres_display: format_acres(req.area_acres_centi),
        area_ha_display: format_hectares_from_centi_acres(req.area_acres_centi),
        service_kind: req.service_kind,
        operation: req.operation.to_uppercase(),
        preferred_window_start: req.preferred_window_start,
        latest_finish: req.latest_finish,
        quantity: req.quantity,
        rate_basis: req.rate_basis,
        state,
        intake_channel,
        preferred_payment_method: req.preferred_payment_method,
        quote,
        assisted_by_fpo_id: req.assisted_by_fpo_id.clone(),
        farmer_confirmed,
        python_ai_invoked: false,
        ai_cost_paise: 0,
        created_at: now,
    })
}

// ---------------------------------------------------------------------------
// Explicit-Action AI Gating & Per-Session Cost Caps (Requirement 2)
// ---------------------------------------------------------------------------

#[derive(Debug, Default)]
pub struct SessionAiBudgetTracker {
    sessions: HashMap<String, SessionBudgetStatus>,
    default_cap_paise: Paise,
}

impl SessionAiBudgetTracker {
    pub fn new(default_cap_paise: Paise) -> Self {
        Self {
            sessions: HashMap::new(),
            default_cap_paise,
        }
    }

    pub fn evaluate_and_charge(&mut self, req: &AiGateRequest) -> Result<AiGateResponse, DomainError> {
        let explicit_action = req.explicit_action.ok_or_else(|| {
            DomainError::AiGateDenied(
                "AI/STT/TTS/OCR requires an explicit user action (TAP_SPEAK, UPLOAD_SOIL_CARD, or UPLOAD_SEED_PACK); structured forms must bypass AI".into(),
            )
        })?;

        // Enforce service-to-action alignment
        match (explicit_action, req.service_kind) {
            (ExplicitAiAction::TapSpeak, AiServiceKind::SarvamStt | AiServiceKind::SarvamTts | AiServiceKind::SarvamLlm) => {}
            (ExplicitAiAction::UploadSoilCard | ExplicitAiAction::UploadSeedPack, AiServiceKind::DocumentAiOcr | AiServiceKind::SarvamLlm) => {}
            _ => {
                return Err(DomainError::AiGateDenied(format!(
                    "service {:?} is not permitted for explicit action {:?}",
                    req.service_kind, explicit_action
                )));
            }
        }

        if req.estimated_cost_paise < 0 {
            return Err(DomainError::Validation("estimated_cost_paise must be non-negative".into()));
        }

        let max_tools = if req.multi_intent {
            MAX_TOOLS_MULTI_INTENT
        } else {
            MAX_TOOLS_PER_TURN
        };
        if req.requested_tool_calls > max_tools {
            return Err(DomainError::AiGateDenied(format!(
                "tool call budget exceeded: requested {} > max {}",
                req.requested_tool_calls, max_tools
            )));
        }

        let entry = self
            .sessions
            .entry(req.session_id.clone())
            .or_insert_with(|| SessionBudgetStatus {
                session_id: req.session_id.clone(),
                cap_paise: self.default_cap_paise,
                spent_paise: 0,
                remaining_paise: self.default_cap_paise,
                tool_calls_used: 0,
                max_tool_calls: max_tools,
            });

        if req.estimated_cost_paise > entry.remaining_paise {
            return Err(DomainError::SessionBudgetExceeded {
                requested_paise: req.estimated_cost_paise,
                remaining_paise: entry.remaining_paise,
            });
        }

        entry.spent_paise += req.estimated_cost_paise;
        entry.remaining_paise = entry.cap_paise - entry.spent_paise;
        entry.tool_calls_used = entry.tool_calls_used.saturating_add(req.requested_tool_calls);

        let readback_summary = match explicit_action {
            ExplicitAiAction::TapSpeak => format!(
                "Readback ({}) for voice draft: \"{}\" — confirm plot, date, quantity, and price before booking.",
                req.locale, req.input_text_or_ref
            ),
            ExplicitAiAction::UploadSoilCard => format!(
                "Soil Health Card OCR queued for {} — extracted units require farmer & qualified adviser confirmation; no dosage generated.",
                req.input_text_or_ref
            ),
            ExplicitAiAction::UploadSeedPack => format!(
                "Seed pack OCR queued for {} — label read only; physical authenticity not established without authorized registry.",
                req.input_text_or_ref
            ),
        };

        Ok(AiGateResponse {
            allowed: true,
            proposal_only: true,
            business_action_executed: false,
            service_kind: req.service_kind,
            explicit_action,
            charged_paise: req.estimated_cost_paise,
            budget: entry.clone(),
            readback_summary,
            critical_slots_requiring_confirmation: vec![
                "plot".to_string(),
                "date_window".to_string(),
                "quantity_and_unit".to_string(),
                "total_paise".to_string(),
            ],
            fallback_hint: Some(
                "Need help? Switch to structured tap-first cards or ask your FPO Field Associate (Saathi Desk).".to_string(),
            ),
        })
    }
}

// ---------------------------------------------------------------------------
// Lean FPO-Hosted Ops Desk & Role Guardrails (Requirement 3)
// ---------------------------------------------------------------------------

/// Validate FPO field associate assisted-draft guardrails (PRD L164, L301, ID-02).
pub fn validate_fpo_assisted_draft(
    req: &FpoAssistedDraftRequest,
    now: DateTime<Utc>,
) -> Result<FpoAssistedDraftResponse, DomainError> {
    if req.actor_role != ActorRole::FpoFieldAssociate {
        return Err(DomainError::GuardrailViolation(
            "only FPO_FIELD_ASSOCIATE can submit FPO-assisted drafts".into(),
        ));
    }
    if req.attempt_confirm_as_farmer {
        return Err(DomainError::GuardrailViolation(
            "ID-02 violation: FPO field associates cannot impersonate farmer consent or confirm bookings".into(),
        ));
    }
    if req.request_farmer_finance_history {
        return Err(DomainError::GuardrailViolation(
            "ID-02 violation: FPO field associates cannot view unpermitted farmer financial data".into(),
        ));
    }
    if req.includes_farmer_credential {
        return Err(DomainError::GuardrailViolation(
            "PRD L301 violation: FPO field associates must never hold or submit farmer passwords, PINs, or raw Aadhaar".into(),
        ));
    }

    let mut intake = req.intake.clone();
    intake.assisted_by_fpo_id = Some(req.fpo_associate_id.clone());
    let draft = build_structured_work_request(&intake, now)?;

    Ok(FpoAssistedDraftResponse {
        draft,
        attributed_to_fpo: req.fpo_associate_id.clone(),
        farmer_consent_required: true,
        readback_required: true,
    })
}

/// Sort FPO ops queue by severity (S0 safety -> S1 breakdown -> S1 dispute -> S1 evidence -> S2 routine)
/// and then by imminent deadline (PRD L301).
pub fn sort_fpo_ops_queue(tickets: &mut [FpoOpsTicket]) {
    tickets.sort_by(|a, b| {
        a.severity
            .cmp(&b.severity)
            .then_with(|| a.deadline_at.cmp(&b.deadline_at))
            .then_with(|| a.created_at.cmp(&b.created_at))
    });
}

/// Create a ticket with automatic immediate escalation for S0 safety and S1 breakdown incidents (PRD L373).
pub fn create_fpo_ticket(req: &CreateFpoTicketRequest, now: DateTime<Utc>) -> FpoOpsTicket {
    let auto_escalate = matches!(
        req.severity,
        TicketSeverity::S0Safety | TicketSeverity::S1Breakdown
    );
    FpoOpsTicket {
        ticket_id: Uuid::new_v4(),
        cluster_id: req.cluster_id.clone(),
        related_request_id: req.related_request_id,
        severity: req.severity,
        status: if auto_escalate {
            TicketStatus::Escalated
        } else {
            TicketStatus::Open
        },
        title: req.title.clone(),
        summary: req.summary.clone(),
        assigned_fpo_associate: req.assigned_fpo_associate.clone(),
        escalated_to_oncall: auto_escalate,
        created_at: now,
        deadline_at: req.deadline_at,
        acknowledged_at: None,
        support_minutes_logged: 0,
    }
}

/// Construct lean FPO-hosted cluster fixed cost model (strictly < INR 10,000 / season).
pub fn build_lean_fpo_cost_model(
    cluster_id: &str,
    fpo_partner_name: &str,
    seasonal_stipend_paise: Paise,
    revenue_share_bps: u32,
    shared_infra_and_compliance_paise: Paise,
) -> FpoClusterCostModel {
    let total = seasonal_stipend_paise + shared_infra_and_compliance_paise;
    FpoClusterCostModel {
        cluster_id: cluster_id.to_string(),
        fpo_partner_name: fpo_partner_name.to_string(),
        seasonal_stipend_paise,
        revenue_share_bps,
        shared_infra_and_compliance_paise,
        total_fixed_cluster_cost_paise: total,
        meets_lean_fixed_cost_target: total < TARGET_MAX_LEAN_FIXED_COST_PAISE,
    }
}

// ---------------------------------------------------------------------------
// Dual-Acknowledged Cash Settlement, PSP & Periodic Provider Invoicing (Requirement 4)
// ---------------------------------------------------------------------------

/// Verify double-entry journal invariant: every line non-negative, total debits == total credits,
/// and platform never holds user funds (PRD L307).
pub fn verify_journal_balanced(entry: &LedgerJournalEntry) -> Result<(), DomainError> {
    if entry.funds_held_by_platform {
        return Err(DomainError::GuardrailViolation(
            "PRD L307 violation: platform cannot hold user funds or operate an unlicensed wallet".into(),
        ));
    }
    let mut debit_sum: Paise = 0;
    let mut credit_sum: Paise = 0;
    for line in &entry.lines {
        if line.debit_paise < 0 || line.credit_paise < 0 {
            return Err(DomainError::Validation("ledger amounts must be non-negative".into()));
        }
        debit_sum += line.debit_paise;
        credit_sum += line.credit_paise;
    }
    if debit_sum != credit_sum || debit_sum != entry.total_debit_paise || credit_sum != entry.total_credit_paise {
        return Err(DomainError::Conflict(format!(
            "unbalanced ledger journal: debit={debit_sum}, credit={credit_sum}"
        )));
    }
    Ok(())
}

/// Apply farmer or provider cash acknowledgement.
/// Prevents unilateral completion claims (Buildbook L53): only reconciles once BOTH parties
/// acknowledge the exact same paid amount.
pub fn apply_cash_acknowledgement(
    existing: Option<CashSettlementRecord>,
    req: &CashAckRequest,
    now: DateTime<Utc>,
) -> Result<CashSettlementRecord, DomainError> {
    if req.paid_amount_paise <= 0 {
        return Err(DomainError::Validation("paid_amount_paise must be positive".into()));
    }
    if req.agreed_platform_fee_paise < 0 {
        return Err(DomainError::Validation("agreed_platform_fee_paise must be non-negative".into()));
    }
    // Guardrail: FPO field associate cannot impersonate farmer cash acknowledgement.
    if req.party == SettlementParty::Farmer && req.actor_role == ActorRole::FpoFieldAssociate {
        return Err(DomainError::GuardrailViolation(
            "ID-02 violation: FPO field associate cannot impersonate farmer cash acknowledgement".into(),
        ));
    }

    let mut rec = existing.unwrap_or(CashSettlementRecord {
        work_request_id: req.work_request_id,
        cluster_id: req.cluster_id.clone(),
        provider_id: req.provider_id.clone(),
        status: CashSettlementStatus::AwaitingCounterpartyAck,
        farmer_ack_paise: None,
        provider_ack_paise: None,
        agreed_platform_fee_paise: req.agreed_platform_fee_paise,
        digital_transfer_claimed: false,
        funds_held_by_platform: false,
        psp_fee_paise: 0,
        journal_entry: None,
        updated_at: now,
    });

    match req.party {
        SettlementParty::Farmer => rec.farmer_ack_paise = Some(req.paid_amount_paise),
        SettlementParty::Provider => rec.provider_ack_paise = Some(req.paid_amount_paise),
    }
    rec.updated_at = now;

    match (rec.farmer_ack_paise, rec.provider_ack_paise) {
        (Some(f_amt), Some(p_amt)) if f_amt == p_amt => {
            rec.status = CashSettlementStatus::ReconciledCash;
            // Balanced ledger journal: direct cash memo + periodic provider fee receivable.
            // Platform holds ZERO user funds and makes ZERO digital transfer claim.
            let lines = vec![
                LedgerLine {
                    account: "MEMO_DIRECT_CASH_PAID_BY_FARMER".to_string(),
                    debit_paise: f_amt,
                    credit_paise: 0,
                },
                LedgerLine {
                    account: "MEMO_DIRECT_CASH_RECEIVED_BY_PROVIDER".to_string(),
                    debit_paise: 0,
                    credit_paise: p_amt,
                },
                LedgerLine {
                    account: "ACCOUNTS_RECEIVABLE_PROVIDER_PERIODIC_FEE".to_string(),
                    debit_paise: rec.agreed_platform_fee_paise,
                    credit_paise: 0,
                },
                LedgerLine {
                    account: "PLATFORM_SERVICE_FEE_REVENUE".to_string(),
                    debit_paise: 0,
                    credit_paise: rec.agreed_platform_fee_paise,
                },
            ];
            let total = f_amt + rec.agreed_platform_fee_paise;
            let entry = LedgerJournalEntry {
                entry_id: Uuid::new_v4(),
                work_request_id: rec.work_request_id,
                payment_method: PaymentMethod::CashDualAck,
                digital_transfer_claimed: false,
                funds_held_by_platform: false,
                lines,
                total_debit_paise: total,
                total_credit_paise: total,
                balanced: true,
                recorded_at: now,
            };
            verify_journal_balanced(&entry)?;
            rec.journal_entry = Some(entry);
        }
        (Some(_), Some(_)) => {
            rec.status = CashSettlementStatus::AmountMismatchDisputed;
            rec.journal_entry = None;
        }
        _ => {
            // Unilateral acknowledgement: NEVER mark reconciled/completed!
            rec.status = CashSettlementStatus::AwaitingCounterpartyAck;
            rec.journal_entry = None;
        }
    }

    Ok(rec)
}

/// Build a balanced contracted PSP checkout journal (no platform wallet/custody).
pub fn build_psp_checkout(
    req: &PspCheckoutRequest,
    now: DateTime<Utc>,
) -> Result<PspCheckoutResponse, DomainError> {
    if req.amount_paise <= 0 {
        return Err(DomainError::Validation("amount_paise must be positive".into()));
    }
    if req.platform_fee_paise < 0 || req.psp_fee_paise < 0 {
        return Err(DomainError::Validation("fees must be non-negative".into()));
    }
    if req.platform_fee_paise > req.amount_paise {
        return Err(DomainError::Validation("platform fee cannot exceed order amount".into()));
    }
    let provider_net = req.amount_paise - req.platform_fee_paise;
    let lines = vec![
        LedgerLine {
            account: "PSP_CONTRACTED_SETTLEMENT_CLEARING".to_string(),
            debit_paise: req.amount_paise,
            credit_paise: 0,
        },
        LedgerLine {
            account: "PROVIDER_DIRECT_PSP_PAYOUT".to_string(),
            debit_paise: 0,
            credit_paise: provider_net,
        },
        LedgerLine {
            account: "PLATFORM_SERVICE_FEE_REVENUE".to_string(),
            debit_paise: 0,
            credit_paise: req.platform_fee_paise,
        },
        LedgerLine {
            account: "PSP_PROCESSING_FEE_EXPENSE".to_string(),
            debit_paise: req.psp_fee_paise,
            credit_paise: 0,
        },
        LedgerLine {
            account: "PSP_FEE_PAYABLE".to_string(),
            debit_paise: 0,
            credit_paise: req.psp_fee_paise,
        },
    ];
    let total = req.amount_paise + req.psp_fee_paise;
    let entry = LedgerJournalEntry {
        entry_id: Uuid::new_v4(),
        work_request_id: req.work_request_id,
        payment_method: PaymentMethod::ContractedPsp,
        digital_transfer_claimed: true,
        funds_held_by_platform: false,
        lines,
        total_debit_paise: total,
        total_credit_paise: total,
        balanced: true,
        recorded_at: now,
    };
    verify_journal_balanced(&entry)?;

    Ok(PspCheckoutResponse {
        work_request_id: req.work_request_id,
        psp_reference: format!("psp_sandbox_{}", &req.idempotency_key),
        status: "SETTLEMENT_INITIATED_BY_PSP".to_string(),
        amount_paise: req.amount_paise,
        psp_fee_paise: req.psp_fee_paise,
        funds_held_by_platform: false,
        journal_entry: entry,
        idempotent_replay: false,
    })
}

/// Aggregate reconciled cash-settled jobs by provider into periodic platform fee invoices
/// so providers avoid the INR 9 (900 paise) per-order PSP fee burden.
pub fn generate_periodic_provider_invoices(
    cluster_id: &str,
    billing_period_label: &str,
    settlements: &[CashSettlementRecord],
    now: DateTime<Utc>,
) -> Vec<ProviderFeeInvoice> {
    let mut by_provider: HashMap<String, Vec<&CashSettlementRecord>> = HashMap::new();
    for s in settlements {
        if s.cluster_id == cluster_id && s.status == CashSettlementStatus::ReconciledCash {
            by_provider.entry(s.provider_id.clone()).or_default().push(s);
        }
    }

    let mut invoices: Vec<ProviderFeeInvoice> = by_provider
        .into_iter()
        .map(|(provider_id, recs)| {
            let total_fee: Paise = recs.iter().map(|r| r.agreed_platform_fee_paise).sum();
            let order_ids: Vec<Uuid> = recs.iter().map(|r| r.work_request_id).collect();
            let count = order_ids.len();
            ProviderFeeInvoice {
                invoice_id: Uuid::new_v4(),
                cluster_id: cluster_id.to_string(),
                provider_id,
                billing_period_label: billing_period_label.to_string(),
                cash_settled_order_ids: order_ids,
                order_count: count,
                total_platform_fee_paise: total_fee,
                psp_fees_saved_paise: (count as Paise) * 900, // INR 9 per order saved
                status: "ISSUED_PERIODIC_INVOICE".to_string(),
                funds_held_by_platform: false,
                issued_at: now,
            }
        })
        .collect();

    invoices.sort_by(|a, b| a.provider_id.cmp(&b.provider_id));
    invoices
}

// ---------------------------------------------------------------------------
// PRD Section 13.3 Telemetry & Unit Economics Aggregator (Requirement 5)
// ---------------------------------------------------------------------------

pub fn compute_cluster_telemetry(
    cluster_id: &str,
    events: &[TelemetryEvent],
    cost_model: FpoClusterCostModel,
) -> ClusterTelemetrySummary {
    let mut completed_orders: u64 = 0;
    let mut failed_or_ineligible_requests: u64 = 0;
    let mut structured_form_orders: u64 = 0;
    let mut voice_fallback_orders: u64 = 0;
    let mut fpo_assisted_orders: u64 = 0;
    let mut cash_settled_orders: u64 = 0;
    let mut psp_settled_orders: u64 = 0;

    let mut total_revenue_paise: Paise = 0;
    let mut total_ai_cost_paise: Paise = 0;
    let mut total_messaging_cost_paise: Paise = 0;
    let mut total_support_minutes: u64 = 0;
    let mut total_support_cost_paise: Paise = 0;
    let mut total_psp_fee_paise: Paise = 0;
    let mut total_cancellation_reserve_paise: Paise = 0;

    let mut support_cases: u64 = 0;
    let mut support_cases_within_sla: u64 = 0;
    let mut slots_total: u64 = 0;
    let mut slots_correct: u64 = 0;

    for ev in events.iter().filter(|e| e.cluster_id == cluster_id) {
        total_revenue_paise += ev.platform_revenue_paise;
        total_ai_cost_paise += ev.ai_cost_paise;
        total_messaging_cost_paise += ev.messaging_cost_paise;
        total_support_minutes += ev.support_minutes as u64;
        total_support_cost_paise += ev.support_cost_paise;
        total_psp_fee_paise += ev.psp_fee_paise;
        total_cancellation_reserve_paise += ev.cancellation_reserve_paise;

        match ev.kind {
            TelemetryEventKind::StructuredFormOrderCompleted => {
                completed_orders += 1;
                structured_form_orders += 1;
            }
            TelemetryEventKind::VoiceAssistedOrderCompleted => {
                completed_orders += 1;
                voice_fallback_orders += 1;
            }
            TelemetryEventKind::FpoAssistedOrderCompleted => {
                completed_orders += 1;
                fpo_assisted_orders += 1;
            }
            TelemetryEventKind::FailedOrIneligibleRequest => {
                failed_or_ineligible_requests += 1;
            }
            TelemetryEventKind::SupportCaseHandled => {
                support_cases += 1;
                if ev.sla_acknowledged_within_one_day == Some(true) {
                    support_cases_within_sla += 1;
                }
            }
            TelemetryEventKind::VoiceReadbackEvaluated => {
                slots_total += ev.critical_slots_total as u64;
                slots_correct += ev.critical_slots_correct as u64;
            }
            TelemetryEventKind::AiInvocation => {}
        }

        match ev.payment_method {
            Some(PaymentMethod::CashDualAck) => cash_settled_orders += 1,
            Some(PaymentMethod::ContractedPsp) => psp_settled_orders += 1,
            None => {}
        }
    }

    let total_variable_cost_paise = total_ai_cost_paise
        + total_messaging_cost_paise
        + total_support_cost_paise
        + total_psp_fee_paise
        + total_cancellation_reserve_paise;

    let ai_msg_support_total =
        total_ai_cost_paise + total_messaging_cost_paise + total_support_cost_paise;

    let ai_messaging_support_per_completed_paise = if completed_orders > 0 {
        ai_msg_support_total / (completed_orders as Paise)
    } else {
        0
    };

    // Reduction % * 100 vs INR 30 (3000 paise) baseline
    let variable_cost_reduction_vs_baseline_percent_x100 = if completed_orders > 0 {
        ((BASELINE_AI_AND_SUPPORT_PAISE - ai_messaging_support_per_completed_paise) * 10_000)
            / BASELINE_AI_AND_SUPPORT_PAISE
    } else {
        0
    };

    let settled_total = cash_settled_orders + psp_settled_orders;
    let cash_share_percent_x100 = if settled_total > 0 {
        (cash_settled_orders * 10_000) / settled_total
    } else {
        0
    };

    let voice_fallback_rate_percent_x100 = if completed_orders > 0 {
        (voice_fallback_orders * 10_000) / completed_orders
    } else {
        0
    };

    let avg_support_minutes_per_case_x100 = if support_cases > 0 {
        (total_support_minutes * 100) / support_cases
    } else {
        0
    };

    let voice_critical_slot_accuracy_percent_x100 = if slots_total > 0 {
        (slots_correct * 10_000) / slots_total
    } else {
        10_000 // no voice errors recorded yet
    };

    let complaint_sla_ack_percent_x100 = if support_cases > 0 {
        (support_cases_within_sla * 10_000) / support_cases
    } else {
        10_000
    };

    let contribution_before_fixed_paise = total_revenue_paise - total_variable_cost_paise;
    let fixed_cluster_cost_paise = cost_model.total_fixed_cluster_cost_paise;
    let net_cluster_margin_paise = contribution_before_fixed_paise - fixed_cluster_cost_paise;

    let g5_economics_gate_passed = net_cluster_margin_paise >= 0
        && fixed_cluster_cost_paise < TARGET_MAX_LEAN_FIXED_COST_PAISE
        && variable_cost_reduction_vs_baseline_percent_x100 >= 4_000 // >= 40.00%
        && complaint_sla_ack_percent_x100 >= 9_000 // >= 90.00%
        && voice_critical_slot_accuracy_percent_x100 >= 9_500; // >= 95.00%

    ClusterTelemetrySummary {
        cluster_id: cluster_id.to_string(),
        completed_orders,
        failed_or_ineligible_requests,
        structured_form_orders,
        voice_fallback_orders,
        fpo_assisted_orders,
        cash_settled_orders,
        psp_settled_orders,
        cash_share_percent_x100,
        voice_fallback_rate_percent_x100,
        total_revenue_paise,
        total_ai_cost_paise,
        total_messaging_cost_paise,
        total_support_minutes,
        total_support_cost_paise,
        total_psp_fee_paise,
        total_cancellation_reserve_paise,
        total_variable_cost_paise,
        ai_messaging_support_per_completed_paise,
        variable_cost_reduction_vs_baseline_percent_x100,
        avg_support_minutes_per_case_x100,
        voice_critical_slot_accuracy_percent_x100,
        complaint_sla_ack_percent_x100,
        contribution_before_fixed_paise,
        fixed_cluster_cost_paise,
        net_cluster_margin_paise,
        g5_economics_gate_passed,
        cost_model,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::Duration;

    fn sample_machinery_request() -> StructuredIntakeRequest {
        let start = Utc::now() + Duration::hours(24);
        StructuredIntakeRequest {
            idempotency_key: "idem-mach-001".into(),
            cluster_id: "khed-pune-01".into(),
            farmer_id: "farmer_a_demo".into(),
            plot_id: "east_field_demo".into(),
            plot_label: "East field".into(),
            area_acres_centi: 200, // 2.00 acres -> ~0.81 ha
            service_kind: ServiceKind::Machinery,
            operation: "ROTAVATOR".into(),
            preferred_window_start: start,
            latest_finish: start + Duration::hours(6),
            quantity: 2,
            rate_basis: RateBasis::Hour,
            locale: "mr-IN".into(),
            preferred_payment_method: PaymentMethod::CashDualAck,
            assisted_by_fpo_id: None,
        }
    }

    #[test]
    fn deterministic_intake_matches_kr001_paise_and_uses_zero_ai() {
        let req = sample_machinery_request();
        let rec = build_structured_work_request(&req, Utc::now()).unwrap();
        assert_eq!(rec.quote.total_paise, 240_000); // INR 2,400 exact
        assert_eq!(rec.area_acres_display, "2 acres");
        assert_eq!(rec.area_ha_display, "~0.81 ha");
        assert!(!rec.python_ai_invoked);
        assert_eq!(rec.ai_cost_paise, 0);
        assert_eq!(rec.intake_channel, IntakeChannel::DeterministicForm);
    }

    #[test]
    fn ai_gate_rejects_implicit_calls_and_enforces_session_budget() {
        let mut tracker = SessionAiBudgetTracker::new(500);
        let implicit_req = AiGateRequest {
            session_id: "sess-1".into(),
            cluster_id: "khed-pune-01".into(),
            farmer_id: "farmer_a_demo".into(),
            explicit_action: None,
            service_kind: AiServiceKind::SarvamStt,
            locale: "mr-IN".into(),
            input_text_or_ref: "rotavator".into(),
            estimated_cost_paise: 150,
            requested_tool_calls: 1,
            multi_intent: false,
        };
        assert!(matches!(
            tracker.evaluate_and_charge(&implicit_req),
            Err(DomainError::AiGateDenied(_))
        ));

        let mut explicit_req = implicit_req;
        explicit_req.explicit_action = Some(ExplicitAiAction::TapSpeak);
        let res = tracker.evaluate_and_charge(&explicit_req).unwrap();
        assert!(res.allowed);
        assert!(res.proposal_only);
        assert!(!res.business_action_executed);
        assert_eq!(res.budget.remaining_paise, 350);

        // Exceed remaining budget
        explicit_req.estimated_cost_paise = 400;
        assert!(matches!(
            tracker.evaluate_and_charge(&explicit_req),
            Err(DomainError::SessionBudgetExceeded { .. })
        ));
    }

    #[test]
    fn fpo_guardrails_block_consent_impersonation_and_finance_access() {
        let now = Utc::now();
        let mut req = FpoAssistedDraftRequest {
            fpo_associate_id: "fpo_assoc_01".into(),
            actor_role: ActorRole::FpoFieldAssociate,
            farmer_id: "farmer_a_demo".into(),
            attempt_confirm_as_farmer: true,
            request_farmer_finance_history: false,
            includes_farmer_credential: false,
            intake: sample_machinery_request(),
        };
        assert!(matches!(
            validate_fpo_assisted_draft(&req, now),
            Err(DomainError::GuardrailViolation(_))
        ));

        req.attempt_confirm_as_farmer = false;
        req.request_farmer_finance_history = true;
        assert!(matches!(
            validate_fpo_assisted_draft(&req, now),
            Err(DomainError::GuardrailViolation(_))
        ));

        req.request_farmer_finance_history = false;
        req.includes_farmer_credential = true;
        assert!(matches!(
            validate_fpo_assisted_draft(&req, now),
            Err(DomainError::GuardrailViolation(_))
        ));

        req.includes_farmer_credential = false;
        let ok = validate_fpo_assisted_draft(&req, now).unwrap();
        assert!(ok.farmer_consent_required);
        assert!(!ok.draft.farmer_confirmed);
        assert_eq!(ok.draft.state, WorkOrderState::AwaitingFarmer);
    }

    #[test]
    fn dual_ack_cash_settlement_prevents_unilateral_completion_and_reconciles_balanced_ledger() {
        let now = Utc::now();
        let req_id = Uuid::new_v4();

        // Provider alone acknowledges -> MUST NOT reconcile
        let provider_ack = CashAckRequest {
            idempotency_key: "cash-1".into(),
            cluster_id: "khed-pune-01".into(),
            work_request_id: req_id,
            provider_id: "provider_a".into(),
            party: SettlementParty::Provider,
            actor_id: "provider_a".into(),
            actor_role: ActorRole::Provider,
            paid_amount_paise: 240_000,
            agreed_platform_fee_paise: 8_800,
        };
        let state1 = apply_cash_acknowledgement(None, &provider_ack, now).unwrap();
        assert_eq!(state1.status, CashSettlementStatus::AwaitingCounterpartyAck);
        assert!(state1.journal_entry.is_none());

        // Farmer acknowledges matching amount -> reconciles with balanced journal & no custody
        let farmer_ack = CashAckRequest {
            idempotency_key: "cash-2".into(),
            cluster_id: "khed-pune-01".into(),
            work_request_id: req_id,
            provider_id: "provider_a".into(),
            party: SettlementParty::Farmer,
            actor_id: "farmer_a_demo".into(),
            actor_role: ActorRole::Farmer,
            paid_amount_paise: 240_000,
            agreed_platform_fee_paise: 8_800,
        };
        let state2 = apply_cash_acknowledgement(Some(state1), &farmer_ack, now).unwrap();
        assert_eq!(state2.status, CashSettlementStatus::ReconciledCash);
        assert!(!state2.digital_transfer_claimed);
        assert!(!state2.funds_held_by_platform);
        let journal = state2.journal_entry.as_ref().unwrap();
        assert!(journal.balanced);
        assert_eq!(journal.total_debit_paise, journal.total_credit_paise);

        // Periodic provider invoice saves INR 9 (900 paise) PSP fee
        let invoices = generate_periodic_provider_invoices("khed-pune-01", "2026-W52", &[state2], now);
        assert_eq!(invoices.len(), 1);
        assert_eq!(invoices[0].total_platform_fee_paise, 8_800);
        assert_eq!(invoices[0].psp_fees_saved_paise, 900);
    }

    #[test]
    fn telemetry_verifies_lean_economics_gate_and_failed_request_costs() {
        let now = Utc::now();
        let cost_model = build_lean_fpo_cost_model(
            "khed-pune-01",
            "Khed Krishi FPO (Demo)",
            600_000, // INR 6,000 seasonal stipend
            500,     // 5% rev share
            250_000, // INR 2,500 shared infra/compliance -> INR 8,500 total (< INR 10,000)
        );
        assert!(cost_model.meets_lean_fixed_cost_target);

        let mut events = Vec::new();
        // 200 form-first cash orders + 52 voice/FPO orders (252 completed total)
        for _ in 0..200 {
            events.push(TelemetryEvent {
                event_id: Uuid::new_v4(),
                cluster_id: "khed-pune-01".into(),
                kind: TelemetryEventKind::StructuredFormOrderCompleted,
                ai_cost_paise: 0,
                messaging_cost_paise: 50,
                support_minutes: 0,
                support_cost_paise: 200,
                psp_fee_paise: 0,
                platform_revenue_paise: 8_800,
                cancellation_reserve_paise: 700,
                payment_method: Some(PaymentMethod::CashDualAck),
                critical_slots_total: 0,
                critical_slots_correct: 0,
                sla_acknowledged_within_one_day: None,
                recorded_at: now,
            });
        }
        for _ in 0..52 {
            events.push(TelemetryEvent {
                event_id: Uuid::new_v4(),
                cluster_id: "khed-pune-01".into(),
                kind: TelemetryEventKind::VoiceAssistedOrderCompleted,
                ai_cost_paise: 600,
                messaging_cost_paise: 100,
                support_minutes: 4,
                support_cost_paise: 1_000,
                psp_fee_paise: 900,
                platform_revenue_paise: 8_800,
                cancellation_reserve_paise: 700,
                payment_method: Some(PaymentMethod::ContractedPsp),
                critical_slots_total: 0,
                critical_slots_correct: 0,
                sla_acknowledged_within_one_day: None,
                recorded_at: now,
            });
        }
        // Include 108 failed/ineligible requests so we never cherry-pick fulfilled jobs
        for _ in 0..108 {
            events.push(TelemetryEvent {
                event_id: Uuid::new_v4(),
                cluster_id: "khed-pune-01".into(),
                kind: TelemetryEventKind::FailedOrIneligibleRequest,
                ai_cost_paise: 50,
                messaging_cost_paise: 25,
                support_minutes: 1,
                support_cost_paise: 250,
                psp_fee_paise: 0,
                platform_revenue_paise: 0,
                cancellation_reserve_paise: 0,
                payment_method: None,
                critical_slots_total: 0,
                critical_slots_correct: 0,
                sla_acknowledged_within_one_day: None,
                recorded_at: now,
            });
        }
        // Voice readback evaluation: 97/100 critical slots (>=95%)
        events.push(TelemetryEvent {
            event_id: Uuid::new_v4(),
            cluster_id: "khed-pune-01".into(),
            kind: TelemetryEventKind::VoiceReadbackEvaluated,
            ai_cost_paise: 0,
            messaging_cost_paise: 0,
            support_minutes: 0,
            support_cost_paise: 0,
            psp_fee_paise: 0,
            platform_revenue_paise: 0,
            cancellation_reserve_paise: 0,
            payment_method: None,
            critical_slots_total: 100,
            critical_slots_correct: 97,
            sla_acknowledged_within_one_day: None,
            recorded_at: now,
        });
        // Support SLA: 19/20 within 1 working day (95% >= 90%)
        for i in 0..20 {
            events.push(TelemetryEvent {
                event_id: Uuid::new_v4(),
                cluster_id: "khed-pune-01".into(),
                kind: TelemetryEventKind::SupportCaseHandled,
                ai_cost_paise: 0,
                messaging_cost_paise: 0,
                support_minutes: 6,
                support_cost_paise: 0,
                psp_fee_paise: 0,
                platform_revenue_paise: 0,
                cancellation_reserve_paise: 0,
                payment_method: None,
                critical_slots_total: 0,
                critical_slots_correct: 0,
                sla_acknowledged_within_one_day: Some(i < 19),
                recorded_at: now,
            });
        }

        let summary = compute_cluster_telemetry("khed-pune-01", &events, cost_model);
        assert_eq!(summary.completed_orders, 252);
        assert_eq!(summary.failed_or_ineligible_requests, 108);
        assert!(summary.variable_cost_reduction_vs_baseline_percent_x100 >= 4_000);
        assert!(summary.net_cluster_margin_paise > 0);
        assert!(summary.g5_economics_gate_passed);
    }
}
