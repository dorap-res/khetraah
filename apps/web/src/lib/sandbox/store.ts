/**
 * Sandbox-only in-memory backend backing /api/v1/* during Milestone 1 PWA development and E2E tests.
 * Uses synthetic data aligned with KhetRaah_Golden_Scenario_KR-001.json.
 * Production builds MUST point KhetRaahApiClient at the Rust Axum backend and refuse sandbox fixtures.
 */

import type {
  BookingDetail,
  ConfirmQuoteInput,
  ConfirmQuoteResponse,
  DeepLinkResolveResponse,
  FarmerProfile,
  FinanceReferral,
  LocaleCode,
  ProblemDetails,
  QuoteSnapshot,
  SeedCheck,
  SoilReport,
  SupportCase,
  WarehouseIntake,
  WorkPlan,
} from '@/lib/api/generated';

export const SESSION_COOKIE_NAME = 'kr_sandbox_session';

interface DeepLinkRecord {
  token: string;
  targetPath: string;
  expiresAtMs: number;
  used: boolean;
}

interface SandboxState {
  locale: LocaleCode;
  sessions: Set<string>;
  otpChallenges: Map<string, { code: string; expiresAtMs: number }>;
  deepLinks: Map<string, DeepLinkRecord>;
  quoteConfirmIdempotency: Map<string, { requestHash: string; response: ConfirmQuoteResponse }>;
  quoteRevisionById: Map<string, number>;
  plan: WorkPlan;
  quotes: Map<string, QuoteSnapshot>;
  bookings: Map<string, BookingDetail>;
  soilReports: Map<string, SoilReport>;
  seedChecks: Map<string, SeedCheck>;
  warehouseIntakes: Map<string, WarehouseIntake>;
  financeReferrals: Map<string, FinanceReferral>;
  supportCases: SupportCase[];
}

function createInitialState(): SandboxState {
  const now = Date.now();
  const eastPlot = {
    id: 'east_field_demo',
    label: 'East field',
    area_original: { value: '2', unit: 'acre', approx_metric: '0.81 ha' },
    area_ha: '0.80937128448',
    season: 'RABI',
    crop_declared: 'WHEAT',
    location_precision: 'VILLAGE_ONLY',
  };

  const plan: WorkPlan = {
    plan_id: 'plan_demo_001',
    revision: 3,
    status: 'PARTIALLY_COMMITTED',
    plot: eastPlot,
    cost: {
      forecast_paise: 494000,
      committed_paise: 224000,
      actual_paid_paise: 0,
      budget_paise: 500000,
      forecast_is_estimate: true,
    },
    proposed_revision_id: 'rev_demo_004',
    requires_explicit_confirmation: true,
    tasks: [
      {
        id: 'task_machine',
        type: 'MACHINE',
        title: 'Prepare field (Rotavator)',
        state: 'CANCELLED',
        risk: 'SUPPLY_RISK',
        window_label: 'Fri, 1 Jan 2027, 1:00–3:00 pm IST (proposed)',
        detail: 'Provider A reported a breakdown. Review replacement Provider B (+₹300 estimate).',
        quote_delta_paise: 30000,
        action_href: '/quotes/q_machine_2',
        action_label: 'Review replacement quote',
      },
      {
        id: 'task_labour',
        type: 'LABOUR',
        title: 'Manual cleanup (4 workers)',
        state: 'CONFIRMED',
        risk: 'PREDECESSOR_RISK',
        window_label: 'Sat, 2 Jan 2027, 8:00 am–4:00 pm IST',
        detail: 'Crew A remains confirmed. Depends on Friday field preparation.',
        action_href: '/requests/br_labour_01',
        action_label: 'View labour request',
      },
      {
        id: 'task_soil',
        type: 'SOIL',
        title: 'Review soil card',
        state: 'NEEDS_CORRECTION',
        risk: 'SOURCE_UNCERTAIN',
        window_label: 'Before input purchase',
        detail: 'Phosphorus listed as 18 with unclear unit. Adviser review required.',
        action_href: '/soil/soil_demo_01',
        action_label: 'Review soil evidence',
      },
    ],
  };

  const quoteB: QuoteSnapshot = {
    quote_id: 'q_machine_2',
    revision: 2,
    task_id: 'task_machine',
    provider_ref: 'provider_b',
    provider_name: 'Provider B · Sample CHC',
    state: 'OFFERED',
    operation: 'ROTAVATOR',
    quantity: { value: '2', unit: 'hour' },
    window_start: '2027-01-01T07:30:00Z',
    window_end: '2027-01-01T09:30:00Z',
    timezone: 'Asia/Kolkata',
    lines: [
      {
        label: 'Equipment + operator (2 hr × ₹1,175)',
        rate_paise: 117500,
        quantity: '2',
        basis: 'hour',
        amount_paise: 235000,
      },
      { label: 'Transport', amount_paise: 30000 },
      { label: 'Service fee', amount_paise: 5000 },
    ],
    total_paise: 270000,
    previous_total_paise: 240000,
    delta_paise: 30000,
    currency: 'INR',
    price_type: 'ESTIMATE',
    terms_version: 'terms-3',
    terms_hash: 'demo_hash_v3',
    terms_summary: [
      'Estimated metered amount — actual hours require two-party review before settlement.',
      'Confirming creates a temporary hold; Provider B must still accept.',
      'Your confirmed Saturday Crew A booking is not modified by this confirmation.',
    ],
    expires_at: '2026-12-31T13:00:00Z',
    availability_status: 'REQUIRES_ACCEPTANCE',
    observed_at: '2026-12-31T11:30:00Z',
    plan_revision: 3,
    plan_forecast_paise: 494000,
    affected_task_notice: 'Fits the Friday 4:00 pm IST latest finish before Saturday manual cleanup.',
    alternatives: [
      {
        quote_id: 'q_machine_2',
        provider_name: 'Provider B · Sample CHC',
        window_label: 'Fri, 1 Jan 2027, 1:00–3:00 pm IST',
        total_paise: 270000,
        delta_paise: 30000,
        feasible: true,
        reason: 'Fits Friday deadline window; requires provider acceptance.',
      },
      {
        quote_id: 'q_machine_c',
        provider_name: 'Provider C · Sample CHC',
        window_label: 'Sat, 2 Jan 2027, 10:00 am–12:00 pm IST',
        total_paise: 250000,
        delta_paise: 10000,
        feasible: false,
        reason: 'Conflicts with Friday latest finish and Saturday manual cleanup.',
      },
    ],
  };

  const bookingLabour: BookingDetail = {
    booking_id: 'br_labour_01',
    task_type: 'LABOUR',
    title: 'Manual cleanup · East field',
    provider_name: 'Sample Crew A',
    status: 'CONFIRMED',
    provider_confirmed: true,
    risk: 'PREDECESSOR_RISK',
    window_label: 'Sat, 2 Jan 2027, 8:00 am–4:00 pm IST',
    total_paise: 224000,
    actual_paid_paise: 0,
    price_type: 'FIXED',
    lines: [
      { label: 'Wages (4 workers × ₹500)', rate_paise: 50000, quantity: '4', basis: 'worker_day', amount_paise: 200000 },
      { label: 'Transport', amount_paise: 20000 },
      { label: 'Service fee', amount_paise: 4000 },
    ],
    timeline: [
      { label: 'Quote reviewed', detail: 'Farmer accepted fixed wage terms', state: 'DONE', timestamp: '2026-12-28T05:00:00Z' },
      { label: 'Confirmed by Crew A', detail: '4 adult workers reserved', state: 'DONE', timestamp: '2026-12-28T06:15:00Z' },
      { label: 'Predecessor risk flagged', detail: 'Machine preparation disrupted — crew not auto-cancelled', state: 'RISK' },
      { label: 'Attendance & completion review', detail: 'Two-party acknowledgement required after shift', state: 'PENDING' },
    ],
    meter_review: {
      kind: 'ATTENDANCE',
      agreed_quantity: '4',
      agreed_unit: 'worker_day',
      actual_quantity: '4',
      farmer_acknowledged: false,
      provider_acknowledged: false,
      variance_requires_review: false,
    },
    receipt_ref: 'RCPT-DEMO-LAB-01',
  };

  const bookingMachine: BookingDetail = {
    booking_id: 'br_demo_071',
    task_type: 'MACHINE',
    title: 'Prepare field (Rotavator) · East field',
    provider_name: 'Provider B · Sample CHC',
    status: 'AWAITING_PROVIDER',
    provider_confirmed: false,
    risk: 'NONE',
    window_label: 'Fri, 1 Jan 2027, 1:00–3:00 pm IST',
    total_paise: 270000,
    actual_paid_paise: 0,
    price_type: 'ESTIMATE',
    lines: quoteB.lines,
    timeline: [
      { label: 'Replacement quote reviewed', detail: 'Farmer explicitly confirmed revised terms-3', state: 'DONE' },
      { label: 'Awaiting Provider B acceptance', detail: 'Slot held until provider accepts or hold expires', state: 'CURRENT' },
      { label: 'Meter & completion review', detail: 'Actual hours must be confirmed by both parties', state: 'PENDING' },
    ],
    meter_review: {
      kind: 'METER',
      agreed_quantity: '2',
      agreed_unit: 'hour',
      actual_quantity: '2',
      farmer_acknowledged: false,
      provider_acknowledged: false,
      variance_requires_review: false,
    },
    receipt_ref: 'RCPT-DEMO-MAC-71',
  };

  const soilReport: SoilReport = {
    report_id: 'soil_demo_01',
    plot_id: 'east_field_demo',
    plot_label: 'East field',
    crop_declared: 'WHEAT',
    sample_date: '2026-12-15',
    status: 'NEEDS_CORRECTION',
    source_scope: 'User-uploaded Soil Health Card OCR (unverified unit)',
    observed_at: '2026-12-26T08:00:00Z',
    recommendation_released: false,
    fields: [
      { key: 'nitrogen', label: 'Nitrogen', literal: 'LOW_ON_LABEL', provenance: 'OCR', needs_confirmation: false },
      { key: 'phosphorus', label: 'Phosphorus', literal: '18', unit: 'UNCLEAR', provenance: 'OCR', needs_confirmation: true },
      { key: 'crop', label: 'Declared crop', literal: 'Wheat (Rabi)', provenance: 'USER_CONFIRMED', needs_confirmation: false },
    ],
    notice: 'Phosphorus unit is unclear. No fertilizer dosage is released without qualified adviser review.',
  };

  const seedCheck: SeedCheck = {
    check_id: 'seed_demo_01',
    status: 'SOURCE_UNAVAILABLE',
    lot_label: 'SB-4421',
    declared_germination_percent: 92,
    authoritative_match: false,
    physical_authenticity: 'NOT_ESTABLISHED',
    source_kind: 'AUTHORIZED_REGISTRY',
    source_status: 'UNAVAILABLE',
    attempted_at: '2026-12-26T08:00:00Z',
    fields: [
      { key: 'lot', label: 'Lot number', literal: 'SB-4421', provenance: 'USER_CONFIRMED', needs_confirmation: false },
      { key: 'germination', label: 'Label germination', literal: '92%', provenance: 'OCR', needs_confirmation: true },
    ],
    next_step: 'REQUEST_MANUAL_VERIFICATION',
  };

  const warehouseIntake: WarehouseIntake = {
    intake_id: 'wh_demo_01',
    warehouse_name: 'Khed Registered Agri-Warehouse (Demo)',
    status: 'INQUIRY_ONLY',
    commodity: 'WHEAT',
    declared_quantity: { value: '20', unit: 'quintal', approx_metric: '2,000 kg' },
    normalized_kg: '2000',
    capacity_status: 'STALE',
    capacity_observed_at: '2026-12-20T06:00:00Z',
    official_receipt_verified: false,
    timeline: [
      { label: '1. Intake appointment', detail: 'Warehouse must confirm live capacity and slot', state: 'CURRENT' },
      { label: '2. Official warehouse receipt', detail: 'Issued and verified only by authorized repository', state: 'PENDING' },
      { label: '3. Regulated lender finance', detail: 'Separate step after verified receipt and approved partner', state: 'PENDING' },
    ],
  };

  const financeReferral: FinanceReferral = {
    referral_id: 'fin_demo_01',
    status: 'NO_OUTBOUND_REFERRAL',
    regulated_partner_approved: false,
    verified_receipt: false,
    receipt_ref: 'Not verified',
    kfs_available: false,
    partner_confirmed: false,
    funds_handled_by_platform: false,
    notice: 'No approved regulated lender or verified warehouse receipt is connected in this sandbox.',
  };

  const deepLinks = new Map<string, DeepLinkRecord>([
    [
      'tg_quote_valid_001',
      {
        token: 'tg_quote_valid_001',
        targetPath: '/quotes/q_machine_2',
        expiresAtMs: now + 60 * 60 * 1000,
        used: false,
      },
    ],
    [
      'tg_request_valid_001',
      {
        token: 'tg_request_valid_001',
        targetPath: '/requests/br_labour_01',
        expiresAtMs: now + 60 * 60 * 1000,
        used: false,
      },
    ],
    [
      'tg_plan_valid_001',
      {
        token: 'tg_plan_valid_001',
        targetPath: '/plan',
        expiresAtMs: now + 60 * 60 * 1000,
        used: false,
      },
    ],
    [
      'tg_expired_001',
      {
        token: 'tg_expired_001',
        targetPath: '/quotes/q_machine_2',
        expiresAtMs: now - 60 * 1000,
        used: false,
      },
    ],
  ]);

  return {
    locale: 'en-IN',
    sessions: new Set<string>(['demo_session_default']),
    otpChallenges: new Map(),
    deepLinks,
    quoteConfirmIdempotency: new Map(),
    quoteRevisionById: new Map([['q_machine_2', 2]]),
    plan,
    quotes: new Map([['q_machine_2', quoteB]]),
    bookings: new Map([
      ['br_labour_01', bookingLabour],
      ['br_demo_071', bookingMachine],
    ]),
    soilReports: new Map([['soil_demo_01', soilReport]]),
    seedChecks: new Map([['seed_demo_01', seedCheck]]),
    warehouseIntakes: new Map([['wh_demo_01', warehouseIntake]]),
    financeReferrals: new Map([['fin_demo_01', financeReferral]]),
    supportCases: [],
  };
}

const globalForSandbox = globalThis as unknown as { __krSandboxState?: SandboxState };

export function getSandboxState(): SandboxState {
  if (!globalForSandbox.__krSandboxState) {
    globalForSandbox.__krSandboxState = createInitialState();
  }
  return globalForSandbox.__krSandboxState;
}

export function makeProblem(
  status: number,
  code: string,
  title: string,
  detail: string,
  extra?: Partial<ProblemDetails>,
): ProblemDetails {
  return {
    type: `https://api.khetraah.invalid/problems/${code.toLowerCase().replace(/_/g, '-')}`,
    title,
    status,
    code,
    detail,
    trace_id: `tr_${Date.now().toString(36)}`,
    ...extra,
  };
}

export function getProfile(authenticated: boolean): FarmerProfile {
  const state = getSandboxState();
  return {
    account_id: 'farmer_a_demo',
    display_name: 'Farmer A',
    role: 'FARMER',
    locale: state.locale,
    village_label: 'Khed area (village only)',
    authenticated,
    plots: [state.plan.plot],
    consents: [
      {
        id: 'consent_demo_confirm',
        purpose: 'Confirm service quotes for East field',
        recipient: 'Verified CHC / Crew partners (per booking)',
        fields: ['plot_area', 'village_zone', 'work_window'],
        policy_version: 'policy-v2.0',
        status: 'ACTIVE',
        issued_at: '2026-12-28T03:30:00Z',
      },
    ],
  };
}

export function resolveDeepLinkToken(
  token: string,
  isAuthenticated: boolean,
): DeepLinkResolveResponse {
  const state = getSandboxState();
  const record = state.deepLinks.get(token);
  if (!record) {
    return {
      status: 'INVALID',
      requires_auth: false,
      reason: 'Link token was not found or has already been revoked.',
    };
  }
  if (record.expiresAtMs <= Date.now()) {
    return {
      status: 'EXPIRED',
      requires_auth: false,
      expires_at: new Date(record.expiresAtMs).toISOString(),
      reason: 'Expiring Telegram deep link has passed its validity window.',
    };
  }
  if (!isAuthenticated) {
    return {
      status: 'AUTH_REQUIRED',
      requires_auth: true,
      expires_at: new Date(record.expiresAtMs).toISOString(),
    };
  }
  return {
    status: 'VALID',
    requires_auth: false,
    target_path: record.targetPath,
    expires_at: new Date(record.expiresAtMs).toISOString(),
  };
}

export function confirmQuoteInSandbox(
  quoteId: string,
  input: ConfirmQuoteInput,
  idempotencyKey: string | null,
): { status: number; body: ConfirmQuoteResponse | ProblemDetails } {
  const state = getSandboxState();
  const quote = state.quotes.get(quoteId);
  if (!quote) {
    return {
      status: 404,
      body: makeProblem(404, 'QUOTE_NOT_FOUND', 'Quote not found', `No quote found for ${quoteId}`),
    };
  }

  const currentRev = state.quoteRevisionById.get(quoteId) ?? quote.revision;
  if (input.expected_revision !== currentRev || input.terms_hash !== quote.terms_hash) {
    return {
      status: 409,
      body: makeProblem(
        409,
        'STALE_QUOTE_REVISION',
        'Quote revision changed',
        'The quote revision or terms changed. Refresh and review the current quote before confirming.',
        { retryable: false, next: 'REFRESH_OPTIONS' },
      ),
    };
  }

  const canonicalHash = JSON.stringify({
    quoteId,
    expected_revision: input.expected_revision,
    terms_hash: input.terms_hash,
    acknowledged_total_paise: input.acknowledged_total_paise,
    plan_revision: input.plan_revision,
  });

  if (idempotencyKey) {
    const existing = state.quoteConfirmIdempotency.get(idempotencyKey);
    if (existing) {
      if (existing.requestHash !== canonicalHash) {
        return {
          status: 409,
          body: makeProblem(
            409,
            'IDEMPOTENCY_KEY_REUSED',
            'Idempotency key reused with different parameters',
            'Start a fresh confirmation when quote terms or amount change.',
          ),
        };
      }
      return {
        status: 201,
        body: { ...existing.response, replayed: true },
      };
    }
  }

  const response: ConfirmQuoteResponse = {
    booking_id: 'br_demo_071',
    status: 'AWAITING_PROVIDER',
    hold_expires_at: '2026-12-31T13:10:00Z',
    version: 1,
    provider_confirmed: false,
    next: 'PROVIDER_ACCEPT',
    replayed: false,
  };

  if (idempotencyKey) {
    state.quoteConfirmIdempotency.set(idempotencyKey, {
      requestHash: canonicalHash,
      response,
    });
  }

  // Update plan machine task to AWAITING_PROVIDER (never auto-confirms provider!)
  const machineTask = state.plan.tasks.find((t) => t.id === 'task_machine');
  if (machineTask) {
    machineTask.state = 'AWAITING_PROVIDER';
    machineTask.detail = 'Requested Provider B · awaiting provider acceptance.';
    machineTask.action_href = '/requests/br_demo_071';
    machineTask.action_label = 'View machine request';
  }

  return { status: 201, body: response };
}
