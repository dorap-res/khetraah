// AUTO-GENERATED from crates/contracts/openapi/openapi.json
// Do not edit manually. Run `npm run generate:api` to regenerate.

export const OPENAPI_CONTRACT_VERSION = "2.0.0" as const;

export interface ProblemDetail {
  type: string;
  title: string;
  status: number;
  code: string;
  detail: string;
  trace_id: string;
  retryable?: boolean;
  next?: string;
}

export interface LogoutResponse {
  revoked: boolean;
}

export interface ActorProfile {
  actor_id: string;
  display_name: string;
  role: "FARMER" | "PARTNER" | "OPS";
  locale: "en" | "hi" | "mr";
  village_label: string;
  verified_identity: boolean;
}

export interface Plot {
  id: string;
  label: string;
  area_value: string;
  area_unit: string;
  area_ha: string;
  season: string;
  crop_declared: string;
  location_precision: string;
}

export interface PlanTask {
  id: string;
  skill: "MACHINE" | "LABOUR" | "SOIL" | "SEED" | "STORAGE" | "FINANCE";
  title: string;
  state: string;
  risk: string;
  window_label: string;
  detail: string;
  estimated_paise: number;
  quote_delta_paise?: number;
  requires_individual_confirmation: boolean;
  confirmed_by_farmer: boolean;
  href: string;
}

export interface WorkPlan {
  plan_id: string;
  plot_id: string;
  revision: number;
  status: string;
  forecast_paise: number;
  committed_paise: number;
  actual_paid_paise: number;
  budget_paise: number;
  forecast_is_estimate: boolean;
  tasks: Array<PlanTask>;
}

export interface ConfirmTaskRequest {
  expected_revision: number;
  acknowledged_impact: boolean;
}

export interface WorkRequest {
  request_id: string;
  task_id: string;
  title: string;
  skill: string;
  status: string;
  window_label: string;
  plot_label: string;
  quote_ids: Array<string>;
  steps: Array<StatusStep>;
}

export interface StatusStep {
  key: string;
  label: string;
  detail: string;
  state: "DONE" | "CURRENT" | "PENDING" | "BLOCKED";
}

export interface QuoteLine {
  label: string;
  rate_paise?: number;
  quantity?: string;
  basis?: string;
  amount_paise: number;
}

export interface QuoteSnapshot {
  quote_id: string;
  revision: number;
  task_id: string;
  provider_ref: string;
  provider_name: string;
  state: string;
  operation: string;
  quantity_value: string;
  quantity_unit: string;
  window_start: string;
  window_end: string;
  timezone: string;
  lines: Array<QuoteLine>;
  total_paise: number;
  previous_total_paise: number;
  currency: string;
  price_type: "ESTIMATE" | "FIXED";
  terms_version: string;
  terms_hash: string;
  expires_at: string;
  availability_source: string;
  availability_observed_at: string;
  availability_status: string;
  feasible: boolean;
  infeasible_reason: string;
}

export interface ConfirmQuoteRequest {
  expected_revision: number;
  terms_hash: string;
  acknowledged_total_paise: number;
  plan_revision: number;
  confirm_scope: string;
  consent_id: string;
}

export interface ConfirmQuoteResponse {
  booking_id: string;
  status: string;
  hold_expires_at: string;
  version: number;
  provider_confirmed: boolean;
  next: string;
}

export interface ConversationMessageRequest {
  client_event_id: string;
  kind: "voice" | "text";
  text: string;
  locale: string;
  plan_id: string;
}

export interface ConversationMessageResponse {
  job_id: string;
  state: string;
  business_action_executed: boolean;
  proposed_tasks: Array<{
    skill: string;
    operation: string;
    summary: string;
    needs_confirmation: Array<string>;
  }>;
}

export interface SoilReport {
  soil_id: string;
  plot_label: string;
  crop_declared: string;
  sample_date: string;
  status: string;
  source_label: string;
  observed_at: string;
  nitrogen_qualifier: string;
  phosphorus_literal: string;
  phosphorus_unit: string;
  dose_released: boolean;
}

export interface SoilReviewSubmitRequest {
  plot_label: string;
  phosphorus_unit_note: string;
}

export interface SeedCheck {
  seed_id: string;
  variety_label: string;
  lot_label: string;
  germination_percent: number;
  status: string;
  source_label: string;
  attempted_at: string;
  authoritative_match: boolean;
  physical_authenticity: string;
}

export interface WarehouseIntake {
  warehouse_id: string;
  facility_name: string;
  commodity: string;
  declared_value: string;
  declared_unit: string;
  normalized_kg: string;
  capacity_state: string;
  intake_status: string;
  official_receipt_ref: string;
  receipt_verified: boolean;
  observed_at: string;
}

export interface FinanceCase {
  finance_id: string;
  regulated_partner_approved: boolean;
  verified_receipt: boolean;
  referral_status: string;
  funds_handled_by_platform: boolean;
  approved_lender_url: string;
  offers: Array<{
    offer_id: string;
    lender_name: string;
    apr_percent: string;
    kfs_version: string;
    expires_at: string;
  }>;
}

export interface SupportCase {
  case_id: string;
  subject: string;
  status: string;
  created_at: string;
  summary: string;
}

export interface CreateSupportCaseRequest {
  subject: string;
  summary: string;
}

export interface PartnerJob {
  booking_id: string;
  asset_or_crew: string;
  operation: string;
  window_label: string;
  status: string;
  amount_paise: number;
  village_label: string;
  can_accept: boolean;
}

export interface PartnerInbox {
  awaiting_count: number;
  confirmed_count: number;
  disruptions_count: number;
  jobs: Array<PartnerJob>;
}

export interface AvailabilitySlot {
  slot_id: string;
  resource_name: string;
  resource_type: "MACHINE" | "CREW";
  window_label: string;
  state: "AVAILABLE" | "HELD" | "CONFIRMED" | "MAINTENANCE";
  capacity: number;
  reserved: number;
}

export interface PartnerAvailabilityPayload {
  slots: Array<AvailabilitySlot>;
}

export interface UpdateAvailabilityRequest {
  slot_id: string;
  state: "AVAILABLE" | "MAINTENANCE";
}

export interface OpsCaseItem {
  case_id: string;
  category: "PLAN_RISK" | "SOIL" | "SEED" | "VERIFICATION" | "DISPUTE" | "RECONCILIATION";
  title: string;
  status: string;
  severity: "HIGH" | "MEDIUM" | "LOW";
  sla_label: string;
  evidence_summary: string;
  source_label: string;
  observed_at: string;
}

export interface OpsQueueSnapshot {
  dependency_risks: number;
  evidence_cases: number;
  open_disputes: number;
  items: Array<OpsCaseItem>;
}

export interface OpsDecisionRequest {
  case_id: string;
  decision: "APPROVED" | "NEEDS_MORE_EVIDENCE" | "REJECTED";
  reason: string;
  reviewer_role: string;
}

export interface AuditEntry {
  event_id: string;
  occurred_at: string;
  actor_label: string;
  action: string;
  target_ref: string;
  reason: string;
}

export interface ApiOperations {
  logout: {
    method: "POST";
    path: "/auth/logout";
    requiresIdempotencyKey: false;
    request: never;
    response: LogoutResponse;
  };
  getMe: {
    method: "GET";
    path: "/me";
    requiresIdempotencyKey: false;
    request: never;
    response: ActorProfile;
  };
  listPlots: {
    method: "GET";
    path: "/plots";
    requiresIdempotencyKey: false;
    request: never;
    response: {
      items: Array<Plot>;
    };
  };
  getPlan: {
    method: "GET";
    path: "/plans/{planId}";
    requiresIdempotencyKey: false;
    request: never;
    response: WorkPlan;
  };
  confirmPlanTask: {
    method: "POST";
    path: "/plans/{planId}/tasks/{taskId}/confirm";
    requiresIdempotencyKey: true;
    request: ConfirmTaskRequest;
    response: WorkPlan;
  };
  getRequest: {
    method: "GET";
    path: "/requests/{requestId}";
    requiresIdempotencyKey: false;
    request: never;
    response: WorkRequest;
  };
  getQuote: {
    method: "GET";
    path: "/quotes/{quoteId}";
    requiresIdempotencyKey: false;
    request: never;
    response: QuoteSnapshot;
  };
  confirmQuote: {
    method: "POST";
    path: "/quotes/{quoteId}/confirm";
    requiresIdempotencyKey: true;
    request: ConfirmQuoteRequest;
    response: ConfirmQuoteResponse;
  };
  submitConversationMessage: {
    method: "POST";
    path: "/conversations/{conversationId}/messages";
    requiresIdempotencyKey: true;
    request: ConversationMessageRequest;
    response: ConversationMessageResponse;
  };
  getSoilReport: {
    method: "GET";
    path: "/soil/{soilId}";
    requiresIdempotencyKey: false;
    request: never;
    response: SoilReport;
  };
  submitSoilReview: {
    method: "POST";
    path: "/soil/{soilId}/submit-review";
    requiresIdempotencyKey: true;
    request: SoilReviewSubmitRequest;
    response: SoilReport;
  };
  getSeedCheck: {
    method: "GET";
    path: "/seed/{seedId}";
    requiresIdempotencyKey: false;
    request: never;
    response: SeedCheck;
  };
  requestSeedReview: {
    method: "POST";
    path: "/seed/{seedId}/review";
    requiresIdempotencyKey: true;
    request: never;
    response: SeedCheck;
  };
  getWarehouseIntake: {
    method: "GET";
    path: "/warehouses/{warehouseId}";
    requiresIdempotencyKey: false;
    request: never;
    response: WarehouseIntake;
  };
  getFinanceCase: {
    method: "GET";
    path: "/finance/{financeId}";
    requiresIdempotencyKey: false;
    request: never;
    response: FinanceCase;
  };
  listSupportCases: {
    method: "GET";
    path: "/support/cases";
    requiresIdempotencyKey: false;
    request: never;
    response: {
      items: Array<SupportCase>;
    };
  };
  createSupportCase: {
    method: "POST";
    path: "/support/cases";
    requiresIdempotencyKey: true;
    request: CreateSupportCaseRequest;
    response: SupportCase;
  };
  getPartnerInbox: {
    method: "GET";
    path: "/providers/inbox";
    requiresIdempotencyKey: false;
    request: never;
    response: PartnerInbox;
  };
  getPartnerAvailability: {
    method: "GET";
    path: "/providers/availability";
    requiresIdempotencyKey: false;
    request: never;
    response: PartnerAvailabilityPayload;
  };
  updatePartnerAvailability: {
    method: "POST";
    path: "/providers/availability";
    requiresIdempotencyKey: true;
    request: UpdateAvailabilityRequest;
    response: PartnerAvailabilityPayload;
  };
  acceptBooking: {
    method: "POST";
    path: "/bookings/{bookingId}/accept";
    requiresIdempotencyKey: true;
    request: never;
    response: PartnerJob;
  };
  getOpsQueues: {
    method: "GET";
    path: "/ops/queues";
    requiresIdempotencyKey: false;
    request: never;
    response: OpsQueueSnapshot;
  };
  submitOpsDecision: {
    method: "POST";
    path: "/ops/review/decide";
    requiresIdempotencyKey: true;
    request: OpsDecisionRequest;
    response: AuditEntry;
  };
  getOpsAudit: {
    method: "GET";
    path: "/ops/audit";
    requiresIdempotencyKey: false;
    request: never;
    response: {
      items: Array<AuditEntry>;
    };
  };
}
