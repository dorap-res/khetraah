/**
 * Synthetic Golden Scenario KR-001 Sandbox Store.
 * Used strictly in non-production/sandbox verification mode so the Next.js PWA
 * exercises real HTTP JSON contracts before the Rust Axum service is deployed.
 */
import type {
  ActorProfile,
  AuditEntry,
  AvailabilitySlot,
  ConfirmQuoteResponse,
  FinanceCase,
  OpsCaseItem,
  PartnerJob,
  Plot,
  QuoteSnapshot,
  SeedCheck,
  SoilReport,
  SupportCase,
  WarehouseIntake,
  WorkPlan,
  WorkRequest,
} from "./generated";

interface SandboxState {
  actor: ActorProfile;
  plots: Plot[];
  plan: WorkPlan;
  requests: Record<string, WorkRequest>;
  quotes: Record<string, QuoteSnapshot>;
  soil: Record<string, SoilReport>;
  seed: Record<string, SeedCheck>;
  warehouses: Record<string, WarehouseIntake>;
  finance: Record<string, FinanceCase>;
  supportCases: SupportCase[];
  partnerJobs: PartnerJob[];
  availability: AvailabilitySlot[];
  opsCases: OpsCaseItem[];
  audit: AuditEntry[];
  idempotencyCache: Record<string, { status: number; body: unknown }>;
}

function createInitialState(): SandboxState {
  return {
    actor: {
      actor_id: "farmer_a_demo",
      display_name: "Farmer A (Sandbox)",
      role: "FARMER",
      locale: "en",
      village_label: "Khed · Pune (Village only)",
      verified_identity: true,
    },
    plots: [
      {
        id: "east_field_demo",
        label: "East field",
        area_value: "2",
        area_unit: "acre",
        area_ha: "0.8094",
        season: "RABI",
        crop_declared: "WHEAT",
        location_precision: "VILLAGE_ONLY",
      },
      {
        id: "west_field_demo",
        label: "West field",
        area_value: "1.5",
        area_unit: "acre",
        area_ha: "0.6070",
        season: "RABI",
        crop_declared: "GRAM",
        location_precision: "VILLAGE_ONLY",
      },
    ],
    plan: {
      plan_id: "plan_demo_001",
      plot_id: "east_field_demo",
      revision: 3,
      status: "PARTIALLY_COMMITTED",
      forecast_paise: 494000,
      committed_paise: 224000,
      actual_paid_paise: 0,
      budget_paise: 500000,
      forecast_is_estimate: true,
      tasks: [
        {
          id: "task_machine",
          skill: "MACHINE",
          title: "Prepare field · Rotavator",
          state: "CANCELLED",
          risk: "SUPPLY_RISK",
          window_label: "Fri, 1 Jan · 1:00–3:00 pm (replacement proposed)",
          detail: "Provider A reported mechanical failure. Review Provider B (+₹300 estimated).",
          estimated_paise: 270000,
          quote_delta_paise: 30000,
          requires_individual_confirmation: true,
          confirmed_by_farmer: false,
          href: "/quotes/quote_machine_b",
        },
        {
          id: "task_labour",
          skill: "LABOUR",
          title: "Manual cleanup · 4 workers",
          state: "CONFIRMED",
          risk: "PREDECESSOR_RISK",
          window_label: "Sat, 2 Jan · 8:00 am–4:00 pm",
          detail: "Confirmed with Crew A. At risk until field preparation completes.",
          estimated_paise: 224000,
          quote_delta_paise: 0,
          requires_individual_confirmation: true,
          confirmed_by_farmer: false,
          href: "/requests/req_labour_001",
        },
        {
          id: "task_soil",
          skill: "SOIL",
          title: "Review soil card · East field",
          state: "NEEDS_CORRECTION",
          risk: "SOURCE_UNCERTAIN",
          window_label: "Before input purchase",
          detail: "Phosphorus value 18 has an unclear unit. Qualified review required.",
          estimated_paise: 0,
          quote_delta_paise: 0,
          requires_individual_confirmation: true,
          confirmed_by_farmer: false,
          href: "/soil/soil_demo_001",
        },
      ],
    },
    requests: {
      req_machine_001: {
        request_id: "req_machine_001",
        task_id: "task_machine",
        title: "Rotavator + operator · 2 acres",
        skill: "MACHINE",
        status: "CANCELLED",
        window_label: "Fri, 1 Jan · 1:00–3:00 pm",
        plot_label: "East field · 2 acre",
        quote_ids: ["quote_machine_b", "quote_machine_c"],
        steps: [
          { key: "draft", label: "Work draft created", detail: "2 acres · East field", state: "DONE" },
          { key: "breakdown", label: "Provider A breakdown", detail: "Original Friday morning slot released", state: "BLOCKED" },
          { key: "replacement", label: "Review replacement quote", detail: "Provider B fits Friday 4 pm deadline", state: "CURRENT" },
          { key: "accept", label: "Provider acceptance", detail: "Required before booking is confirmed", state: "PENDING" },
        ],
      },
      req_labour_001: {
        request_id: "req_labour_001",
        task_id: "task_labour",
        title: "Manual cleanup · 4 workers",
        skill: "LABOUR",
        status: "CONFIRMED",
        window_label: "Sat, 2 Jan · 8:00 am–4:00 pm",
        plot_label: "East field · 2 acre",
        quote_ids: ["quote_labour_a"],
        steps: [
          { key: "quote", label: "Quote reviewed", detail: "4 workers × ₹500 + transport + fee = ₹2,240", state: "DONE" },
          { key: "provider", label: "Confirmed by Crew A", detail: "Not auto-cancelled on machine disruption", state: "DONE" },
          { key: "attendance", label: "Two-party attendance review", detail: "Required at job completion", state: "CURRENT" },
        ],
      },
    },
    quotes: {
      quote_machine_b: {
        quote_id: "quote_machine_b",
        revision: 2,
        task_id: "task_machine",
        provider_ref: "provider_b",
        provider_name: "Provider B · Sample CHC",
        state: "OFFERED",
        operation: "ROTAVATOR",
        quantity_value: "2",
        quantity_unit: "hour",
        window_start: "2027-01-01T07:30:00Z",
        window_end: "2027-01-01T09:30:00Z",
        timezone: "Asia/Kolkata",
        lines: [
          { label: "Equipment + operator", rate_paise: 117500, quantity: "2", basis: "hour", amount_paise: 235000 },
          { label: "Transport", amount_paise: 30000 },
          { label: "Service fee", amount_paise: 5000 },
        ],
        total_paise: 270000,
        previous_total_paise: 240000,
        currency: "INR",
        price_type: "ESTIMATE",
        terms_version: "terms-3",
        terms_hash: "demo_hash_rev2",
        expires_at: "2027-01-01T07:00:00Z",
        availability_source: "PROVIDER_QUOTE",
        availability_observed_at: "2026-12-31T11:30:00Z",
        availability_status: "REQUIRES_ACCEPTANCE",
        feasible: true,
        infeasible_reason: "",
      },
      quote_machine_c: {
        quote_id: "quote_machine_c",
        revision: 1,
        task_id: "task_machine",
        provider_ref: "provider_c",
        provider_name: "Provider C · Sample CHC",
        state: "INFEASIBLE",
        operation: "ROTAVATOR",
        quantity_value: "2",
        quantity_unit: "hour",
        window_start: "2027-01-02T04:30:00Z",
        window_end: "2027-01-02T06:30:00Z",
        timezone: "Asia/Kolkata",
        lines: [
          { label: "Equipment + operator", rate_paise: 105000, quantity: "2", basis: "hour", amount_paise: 210000 },
          { label: "Transport", amount_paise: 30000 },
        ],
        total_paise: 240000,
        previous_total_paise: 240000,
        currency: "INR",
        price_type: "ESTIMATE",
        terms_version: "terms-1",
        terms_hash: "demo_hash_c",
        expires_at: "2027-01-01T07:00:00Z",
        availability_source: "PROVIDER_QUOTE",
        availability_observed_at: "2026-12-31T11:30:00Z",
        availability_status: "REJECT_LATEST_FINISH",
        feasible: false,
        infeasible_reason: "Conflicts with Friday 4:00 pm latest finish and Saturday cleanup task.",
      },
      quote_labour_a: {
        quote_id: "quote_labour_a",
        revision: 1,
        task_id: "task_labour",
        provider_ref: "crew_a",
        provider_name: "Crew A · Verified Demo",
        state: "CONFIRMED",
        operation: "MANUAL_CLEANUP",
        quantity_value: "4",
        quantity_unit: "worker_day",
        window_start: "2027-01-02T02:30:00Z",
        window_end: "2027-01-02T10:30:00Z",
        timezone: "Asia/Kolkata",
        lines: [
          { label: "Wage (4 workers × ₹500)", rate_paise: 50000, quantity: "4", basis: "worker_day", amount_paise: 200000 },
          { label: "Transport", amount_paise: 20000 },
          { label: "Service fee", amount_paise: 4000 },
        ],
        total_paise: 224000,
        previous_total_paise: 224000,
        currency: "INR",
        price_type: "FIXED",
        terms_version: "terms-2",
        terms_hash: "demo_hash_labour_1",
        expires_at: "2027-01-02T01:00:00Z",
        availability_source: "CREW_CALENDAR",
        availability_observed_at: "2026-12-28T04:00:00Z",
        availability_status: "CONFIRMED",
        feasible: true,
        infeasible_reason: "",
      },
    },
    soil: {
      soil_demo_001: {
        soil_id: "soil_demo_001",
        plot_label: "East field",
        crop_declared: "WHEAT",
        sample_date: "2026-12-15",
        status: "NEEDS_CORRECTION",
        source_label: "User-uploaded Soil Health Card (OCR tentative)",
        observed_at: "2026-12-28T04:10:00Z",
        nitrogen_qualifier: "LOW_ON_LABEL",
        phosphorus_literal: "18",
        phosphorus_unit: "UNCLEAR",
        dose_released: false,
      },
    },
    seed: {
      seed_demo_001: {
        seed_id: "seed_demo_001",
        variety_label: "Pusa Basmati 1121",
        lot_label: "SB-4421",
        germination_percent: 92,
        status: "SOURCE_UNAVAILABLE",
        source_label: "Authorized Seed Registry (SATHI — not connected)",
        attempted_at: "2026-12-26T08:00:00Z",
        authoritative_match: false,
        physical_authenticity: "NOT_ESTABLISHED",
      },
    },
    warehouses: {
      wh_demo_001: {
        warehouse_id: "wh_demo_001",
        facility_name: "Khed Agri Warehouse · Sample",
        commodity: "WHEAT",
        declared_value: "20",
        declared_unit: "quintal",
        normalized_kg: "2000",
        capacity_state: "STALE",
        intake_status: "INQUIRY_ONLY",
        official_receipt_ref: "NOT_ISSUED",
        receipt_verified: false,
        observed_at: "2026-12-25T10:00:00Z",
      },
    },
    finance: {
      fin_demo_001: {
        finance_id: "fin_demo_001",
        regulated_partner_approved: false,
        verified_receipt: false,
        referral_status: "NO_OUTBOUND_REFERRAL",
        funds_handled_by_platform: false,
        approved_lender_url: "https://lender.example.invalid/kfs",
        offers: [],
      },
    },
    supportCases: [
      {
        case_id: "SUP-1001",
        subject: "Machine breakdown coordination",
        status: "OPEN",
        created_at: "2026-12-31T11:35:00Z",
        summary: "Provider A reported mechanical failure before Friday slot.",
      },
    ],
    partnerJobs: [
      {
        booking_id: "br_demo_071",
        asset_or_crew: "Provider B · Rotavator (asset_b)",
        operation: "ROTAVATOR",
        window_label: "Fri, 1 Jan · 1:00–3:00 pm",
        status: "AWAITING_PROVIDER",
        amount_paise: 270000,
        village_label: "Khed · East field (2 acres)",
        can_accept: true,
      },
      {
        booking_id: "br_demo_052",
        asset_or_crew: "Crew A · 4 workers (capacity 6)",
        operation: "MANUAL_CLEANUP",
        window_label: "Sat, 2 Jan · 8:00 am–4:00 pm",
        status: "CONFIRMED",
        amount_paise: 224000,
        village_label: "Khed · East field (2 acres)",
        can_accept: false,
      },
    ],
    availability: [
      {
        slot_id: "slot_a_fri_am",
        resource_name: "Provider A · Rotavator",
        resource_type: "MACHINE",
        window_label: "Fri, 1 Jan · 9:00–11:00 am",
        state: "MAINTENANCE",
        capacity: 1,
        reserved: 0,
      },
      {
        slot_id: "slot_b_fri_pm",
        resource_name: "Provider B · Rotavator",
        resource_type: "MACHINE",
        window_label: "Fri, 1 Jan · 1:00–3:00 pm",
        state: "HELD",
        capacity: 1,
        reserved: 1,
      },
      {
        slot_id: "slot_crew_sat",
        resource_name: "Crew A · Cleanup team",
        resource_type: "CREW",
        window_label: "Sat, 2 Jan · 8:00 am–4:00 pm",
        state: "CONFIRMED",
        capacity: 6,
        reserved: 4,
      },
      {
        slot_id: "slot_b_sat_pm",
        resource_name: "Provider B · Rotavator",
        resource_type: "MACHINE",
        window_label: "Sat, 2 Jan · 2:00–4:00 pm",
        state: "AVAILABLE",
        capacity: 1,
        reserved: 0,
      },
    ],
    opsCases: [
      {
        case_id: "KR-1041",
        category: "PLAN_RISK",
        title: "East field · Saturday cleanup at risk",
        status: "REVIEW_REQUIRED",
        severity: "HIGH",
        sla_label: "Due in 2h",
        evidence_summary: "Provider A cancelled; Provider B fits deadline (+₹300). Farmer explicit consent required.",
        source_label: "Plan DAG Projection · rev 3",
        observed_at: "2026-12-31T11:30:00Z",
      },
      {
        case_id: "KR-1043",
        category: "SOIL",
        title: "Soil card · Unclear phosphorus unit",
        status: "NEEDS_CORRECTION",
        severity: "MEDIUM",
        sla_label: "Due in 12h",
        evidence_summary: "Phosphorus literal '18' has missing measurement unit. Dose blocked until adviser review.",
        source_label: "OCR Extraction · tentative",
        observed_at: "2026-12-28T04:10:00Z",
      },
      {
        case_id: "KR-1044",
        category: "SEED",
        title: "Seed lot SB-4421 · Registry unavailable",
        status: "SOURCE_UNAVAILABLE",
        severity: "MEDIUM",
        sla_label: "Due in 24h",
        evidence_summary: "Authorized seed registry not connected; physical authenticity not established.",
        source_label: "Seed Trace Lookup · offline",
        observed_at: "2026-12-26T08:00:00Z",
      },
      {
        case_id: "KR-1045",
        category: "DISPUTE",
        title: "Meter variance review · +0.5h over estimate",
        status: "WAITING_PARTY",
        severity: "HIGH",
        sla_label: "Due in 6h",
        evidence_summary: "Actual metered work exceeded cap by 0.5h; no auto-debit permitted without two-party agreement.",
        source_label: "Meter/Attendance Evidence",
        observed_at: "2026-12-30T15:20:00Z",
      },
    ],
    audit: [
      {
        event_id: "evt_003",
        occurred_at: "2026-12-31T11:30:00Z",
        actor_label: "provider_a (PROVIDER)",
        action: "provider.breakdown_reported",
        target_ref: "booking_a / plan_demo_001",
        reason: "MECHANICAL_FAILURE; future slot released; labour preserved with PREDECESSOR_RISK",
      },
      {
        event_id: "evt_002",
        occurred_at: "2026-12-28T05:00:00Z",
        actor_label: "crew_a (PROVIDER)",
        action: "booking.accepted",
        target_ref: "br_demo_052",
        reason: "4 workers reserved from capacity 6 for Saturday shift",
      },
      {
        event_id: "evt_001",
        occurred_at: "2026-12-28T03:30:00Z",
        actor_label: "farmer_a_demo (FARMER)",
        action: "plan.proposed",
        target_ref: "plan_demo_001",
        reason: "Initial Rabi Wheat plan created for East field (2 acres)",
      },
    ],
    idempotencyCache: {},
  };
}

const globalStore = globalThis as unknown as { __khetraahSandbox?: SandboxState };

export function getSandboxState(): SandboxState {
  if (!globalStore.__khetraahSandbox) {
    globalStore.__khetraahSandbox = createInitialState();
  }
  return globalStore.__khetraahSandbox;
}

export function confirmSandboxQuote(
  quoteId: string,
  expectedRevision: number,
  termsHash: string,
  idempotencyKey: string
): { status: number; body: ConfirmQuoteResponse | Record<string, unknown> } {
  const state = getSandboxState();
  const cacheKey = `confirmQuote:${quoteId}:${idempotencyKey}`;
  if (state.idempotencyCache[cacheKey]) {
    return state.idempotencyCache[cacheKey] as {
      status: number;
      body: ConfirmQuoteResponse;
    };
  }

  const quote = state.quotes[quoteId];
  if (!quote) {
    return {
      status: 404,
      body: {
        type: "https://api.khetraah.invalid/problems/not-found",
        title: "Quote not found",
        status: 404,
        code: "QUOTE_NOT_FOUND",
        detail: `Quote ${quoteId} does not exist.`,
        trace_id: "tr_sandbox_404",
      },
    };
  }

  if (!quote.feasible) {
    return {
      status: 409,
      body: {
        type: "https://api.khetraah.invalid/problems/infeasible-quote",
        title: "Quote not feasible",
        status: 409,
        code: "QUOTE_INFEASIBLE",
        detail: quote.infeasible_reason || "Quote violates plan deadline constraints.",
        trace_id: "tr_sandbox_infeasible",
        retryable: false,
        next: "REFRESH_OPTIONS",
      },
    };
  }

  if (quote.revision !== expectedRevision || quote.terms_hash !== termsHash) {
    return {
      status: 409,
      body: {
        type: "https://api.khetraah.invalid/problems/stale-quote",
        title: "Quote revision changed",
        status: 409,
        code: "STALE_QUOTE_REVISION",
        detail: "The quote revision or terms changed while offline. Review the refreshed quote before confirming.",
        trace_id: "tr_sandbox_stale",
        retryable: false,
        next: "REVIEW_REFRESHED_QUOTE",
      },
    };
  }

  quote.state = "AWAITING_PROVIDER";
  const task = state.plan.tasks.find((t) => t.id === quote.task_id);
  if (task) {
    task.state = "AWAITING_PROVIDER";
    task.confirmed_by_farmer = true;
  }

  const response: ConfirmQuoteResponse = {
    booking_id: "br_demo_071",
    status: "AWAITING_PROVIDER",
    hold_expires_at: "2026-12-31T13:10:00Z",
    version: 1,
    provider_confirmed: false,
    next: "PROVIDER_ACCEPT",
  };

  state.audit.unshift({
    event_id: `evt_${Date.now()}`,
    occurred_at: new Date().toISOString(),
    actor_label: "farmer_a_demo (FARMER)",
    action: "booking.held",
    target_ref: `${quoteId} -> ${response.booking_id}`,
    reason: `Explicit farmer consent recorded (idempotency: ${idempotencyKey})`,
  });

  const result = { status: 201, body: response };
  state.idempotencyCache[cacheKey] = result;
  return result;
}
