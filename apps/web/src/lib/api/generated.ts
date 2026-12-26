// AUTO-GENERATED FROM crates/contracts/openapi/openapi.yaml
// Do not edit manually. Run `npm run generate:api` to regenerate.

export type LocaleCode = "en-IN" | "hi-IN" | "mr-IN";

export type RoleKind = "FARMER" | "PARTNER" | "OPS";

export type RiskOverlay = "NONE" | "SUPPLY_RISK" | "PREDECESSOR_RISK" | "SOURCE_STALE" | "SOURCE_UNCERTAIN" | "DEADLINE_RISK" | "BUDGET_RISK" | "SAFETY_REVIEW";

export interface ProblemDetails {
  type: string;
  title: string;
  status: number;
  code: string;
  detail: string;
  trace_id: string;
  retryable?: boolean;
  next?: string;
}

export interface OtpRequestInput {
  channel: "SMS" | "TELEGRAM";
  contact_hint?: string;
  purpose: string;
}

export interface OtpChallengeResponse {
  challenge_id: string;
  expires_at: string;
  attempts_remaining: number;
}

export interface OtpVerifyInput {
  challenge_id: string;
  code: string;
  deep_link_token?: string;
}

export interface SessionResponse {
  authenticated: boolean;
  account_id: string;
  role: RoleKind;
  locale: LocaleCode;
  redirect_path?: string;
}

export interface LogoutResponse {
  revoked: boolean;
}

export interface DeepLinkResolveInput {
  token: string;
}

export interface DeepLinkResolveResponse {
  status: "VALID" | "AUTH_REQUIRED" | "EXPIRED" | "INVALID";
  requires_auth: boolean;
  target_path?: string;
  expires_at?: string;
  reason?: string;
}

export interface QuantityValue {
  value: string;
  unit: string;
  approx_metric?: string;
}

export interface PlotSummary {
  id: string;
  label: string;
  area_original: QuantityValue;
  area_ha: string;
  season: string;
  crop_declared: string;
  location_precision: string;
}

export interface FarmerProfile {
  account_id: string;
  display_name: string;
  role: RoleKind;
  locale: LocaleCode;
  village_label: string;
  authenticated: boolean;
  plots: Array<PlotSummary>;
  consents: Array<ConsentRecord>;
}

export interface UpdateProfileInput {
  locale?: LocaleCode;
}

export interface ConsentRecord {
  id: string;
  purpose: string;
  recipient: string;
  fields: Array<string>;
  policy_version: string;
  status: "ACTIVE" | "WITHDRAWN" | "EXPIRED";
  issued_at: string;
}

export interface PlanCostEnvelope {
  forecast_paise: number;
  committed_paise: number;
  actual_paid_paise: number;
  budget_paise: number;
  forecast_is_estimate: boolean;
}

export interface PlanTaskSummary {
  id: string;
  type: "MACHINE" | "LABOUR" | "SOIL" | "SEED" | "WAREHOUSE" | "FINANCE";
  title: string;
  state: string;
  risk: RiskOverlay;
  window_label: string;
  detail: string;
  quote_delta_paise?: number;
  action_href: string;
  action_label: string;
}

export interface WorkPlan {
  plan_id: string;
  revision: number;
  status: string;
  plot: PlotSummary;
  cost: PlanCostEnvelope;
  tasks: Array<PlanTaskSummary>;
  proposed_revision_id?: string;
  requires_explicit_confirmation?: boolean;
}

export interface QuoteLineItem {
  label: string;
  rate_paise?: number;
  quantity?: string;
  basis?: string;
  amount_paise: number;
}

export interface QuoteAlternative {
  quote_id: string;
  provider_name: string;
  window_label: string;
  total_paise: number;
  delta_paise?: number;
  feasible: boolean;
  reason: string;
}

export interface QuoteSnapshot {
  quote_id: string;
  revision: number;
  task_id: string;
  provider_ref: string;
  provider_name: string;
  state: string;
  operation: string;
  quantity: QuantityValue;
  window_start: string;
  window_end: string;
  timezone: string;
  lines: Array<QuoteLineItem>;
  total_paise: number;
  previous_total_paise?: number;
  delta_paise?: number;
  currency: "INR";
  price_type: "ESTIMATE" | "FIXED" | "CAPPED";
  terms_version: string;
  terms_hash: string;
  terms_summary: Array<string>;
  expires_at: string;
  availability_status: string;
  observed_at: string;
  plan_revision: number;
  plan_forecast_paise: number;
  affected_task_notice?: string;
  alternatives?: Array<QuoteAlternative>;
}

export interface ConfirmQuoteInput {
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
  replayed?: boolean;
}

export interface TimelineStep {
  label: string;
  detail: string;
  timestamp?: string;
  state: "DONE" | "CURRENT" | "PENDING" | "RISK";
}

export interface BookingDetail {
  booking_id: string;
  task_type: "MACHINE" | "LABOUR";
  title: string;
  provider_name: string;
  status: string;
  provider_confirmed: boolean;
  risk?: RiskOverlay;
  window_label: string;
  total_paise: number;
  actual_paid_paise: number;
  price_type: "ESTIMATE" | "FIXED" | "CAPPED";
  lines: Array<QuoteLineItem>;
  timeline: Array<TimelineStep>;
  meter_review: MeterAttendanceSummary;
  receipt_ref?: string;
}

export interface MeterAttendanceSummary {
  kind: "METER" | "ATTENDANCE";
  agreed_quantity: string;
  agreed_unit: string;
  actual_quantity: string;
  farmer_acknowledged: boolean;
  provider_acknowledged: boolean;
  variance_requires_review: boolean;
}

export interface AcknowledgeBookingInput {
  actual_quantity: string;
  accepted: boolean;
  note?: string;
}

export interface ConversationMessageInput {
  client_event_id: string;
  kind: "text" | "voice_transcript";
  text: string;
  locale: LocaleCode;
  plan_id?: string;
}

export interface ProposedIntent {
  skill: string;
  operation: string;
  summary: string;
  needs_confirmation: Array<string>;
}

export interface ConversationMessageResponse {
  job_id: string;
  state: string;
  business_action_executed: boolean;
  proposal_only: boolean;
  clarify?: string;
  intents: Array<ProposedIntent>;
}

export interface EvidenceField {
  key: string;
  label: string;
  literal: string;
  unit?: string;
  provenance: string;
  needs_confirmation: boolean;
}

export interface SoilReport {
  report_id: string;
  plot_id: string;
  plot_label: string;
  crop_declared: string;
  sample_date: string;
  status: string;
  source_scope: string;
  observed_at: string;
  recommendation_released: boolean;
  fields: Array<EvidenceField>;
  notice: string;
}

export interface SubmitSoilReviewInput {
  confirmed_plot_id: string;
  crop_declared: string;
  unit_note?: string;
}

export interface SeedCheck {
  check_id: string;
  status: "MATCH_FOUND" | "MISMATCH" | "NO_RECORD_IN_SOURCE" | "SOURCE_UNAVAILABLE" | "UNREADABLE" | "REVIEW_PENDING";
  lot_label: string;
  declared_germination_percent: number;
  authoritative_match: boolean;
  physical_authenticity: string;
  source_kind: string;
  source_status: string;
  attempted_at: string;
  fields: Array<EvidenceField>;
  next_step: string;
}

export interface SeedReviewInput {
  reason: string;
}

export interface WarehouseIntake {
  intake_id: string;
  warehouse_name: string;
  status: string;
  commodity: string;
  declared_quantity: QuantityValue;
  normalized_kg: string;
  capacity_status: "LIVE_CONFIRMED" | "STALE" | "UNAVAILABLE";
  capacity_observed_at: string;
  official_receipt_verified: boolean;
  official_receipt_ref?: string;
  timeline: Array<TimelineStep>;
}

export interface WarehouseIntakeRequestInput {
  requested_date: string;
  note?: string;
}

export interface FinanceReferral {
  referral_id: string;
  status: string;
  regulated_partner_approved: boolean;
  verified_receipt: boolean;
  receipt_ref: string;
  kfs_available: boolean;
  partner_confirmed: boolean;
  funds_handled_by_platform: boolean;
  notice: string;
}

export interface CreateFinanceReferralInput {
  receipt_id: string;
  offer_id: string;
  consent_id: string;
  recipient_ref: string;
}

export interface SupportCase {
  case_id: string;
  status: string;
  category: string;
  summary: string;
  created_at: string;
}

export interface SupportCaseList {
  cases: Array<SupportCase>;
}

export interface CreateSupportCaseInput {
  category: string;
  summary: string;
  related_ref?: string;
}

export class ApiError extends Error {
  public readonly status: number;
  public readonly problem: ProblemDetails;

  constructor(problem: ProblemDetails) {
    super(problem.detail || problem.title);
    this.name = "ApiError";
    this.status = problem.status;
    this.problem = problem;
  }
}

export interface RequestOptions {
  idempotencyKey?: string;
  signal?: AbortSignal;
  headers?: Record<string, string>;
}

export class KhetRaahApiClient {
  private readonly baseUrl: string;

  constructor(baseUrl = "/api/v1") {
    this.baseUrl = baseUrl.replace(/\/$/, "");
  }

  private async request<T>(method: string, path: string, body?: unknown, options?: RequestOptions): Promise<T> {
    const headers: Record<string, string> = {
      Accept: "application/json",
      ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      ...(options?.idempotencyKey ? { "Idempotency-Key": options.idempotencyKey } : {}),
      ...(options?.headers ?? {}),
    };
    const response = await fetch(`${this.baseUrl}${path}`, {
      method,
      headers,
      credentials: "same-origin",
      cache: "no-store",
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: options?.signal,
    });
    if (!response.ok) {
      let problem: ProblemDetails;
      try {
        problem = (await response.json()) as ProblemDetails;
      } catch {
        problem = {
          type: "about:blank",
          title: response.statusText || "Request failed",
          status: response.status,
          code: "HTTP_ERROR",
          detail: `Request failed with status ${response.status}`,
          trace_id: "client-fallback",
        };
      }
      throw new ApiError(problem);
    }
    return (await response.json()) as T;
  }

  async requestOtp(body: OtpRequestInput, options?: RequestOptions): Promise<OtpChallengeResponse> {
    return this.request<OtpChallengeResponse>("POST", `/auth/otp/request`, body, options);
  }

  async verifyOtp(body: OtpVerifyInput, options?: RequestOptions): Promise<SessionResponse> {
    return this.request<SessionResponse>("POST", `/auth/otp/verify`, body, options);
  }

  async logout(options?: RequestOptions): Promise<LogoutResponse> {
    return this.request<LogoutResponse>("POST", `/auth/logout`, undefined, options);
  }

  async resolveDeepLink(body: DeepLinkResolveInput, options?: RequestOptions): Promise<DeepLinkResolveResponse> {
    return this.request<DeepLinkResolveResponse>("POST", `/auth/deep-link/resolve`, body, options);
  }

  async getMe(options?: RequestOptions): Promise<FarmerProfile> {
    return this.request<FarmerProfile>("GET", `/me`, undefined, options);
  }

  async updateMe(body: UpdateProfileInput, options?: RequestOptions): Promise<FarmerProfile> {
    return this.request<FarmerProfile>("PATCH", `/me`, body, options);
  }

  async getPlan(id: string, options?: RequestOptions): Promise<WorkPlan> {
    return this.request<WorkPlan>("GET", `/plans/${encodeURIComponent(id)}`, undefined, options);
  }

  async getQuote(id: string, options?: RequestOptions): Promise<QuoteSnapshot> {
    return this.request<QuoteSnapshot>("GET", `/quotes/${encodeURIComponent(id)}`, undefined, options);
  }

  async confirmQuote(id: string, body: ConfirmQuoteInput, options?: RequestOptions): Promise<ConfirmQuoteResponse> {
    return this.request<ConfirmQuoteResponse>("POST", `/quotes/${encodeURIComponent(id)}/confirm`, body, options);
  }

  async getBooking(id: string, options?: RequestOptions): Promise<BookingDetail> {
    return this.request<BookingDetail>("GET", `/bookings/${encodeURIComponent(id)}`, undefined, options);
  }

  async acknowledgeBooking(id: string, body: AcknowledgeBookingInput, options?: RequestOptions): Promise<BookingDetail> {
    return this.request<BookingDetail>("POST", `/bookings/${encodeURIComponent(id)}/acknowledge`, body, options);
  }

  async sendConversationMessage(id: string, body: ConversationMessageInput, options?: RequestOptions): Promise<ConversationMessageResponse> {
    return this.request<ConversationMessageResponse>("POST", `/conversations/${encodeURIComponent(id)}/messages`, body, options);
  }

  async getSoilReport(id: string, options?: RequestOptions): Promise<SoilReport> {
    return this.request<SoilReport>("GET", `/soil/${encodeURIComponent(id)}`, undefined, options);
  }

  async submitSoilReview(id: string, body: SubmitSoilReviewInput, options?: RequestOptions): Promise<SoilReport> {
    return this.request<SoilReport>("POST", `/soil/${encodeURIComponent(id)}/submit-review`, body, options);
  }

  async getSeedCheck(id: string, options?: RequestOptions): Promise<SeedCheck> {
    return this.request<SeedCheck>("GET", `/seed/${encodeURIComponent(id)}`, undefined, options);
  }

  async requestSeedReview(id: string, body: SeedReviewInput, options?: RequestOptions): Promise<SeedCheck> {
    return this.request<SeedCheck>("POST", `/seed/${encodeURIComponent(id)}/review`, body, options);
  }

  async getWarehouseIntake(id: string, options?: RequestOptions): Promise<WarehouseIntake> {
    return this.request<WarehouseIntake>("GET", `/warehouses/intakes/${encodeURIComponent(id)}`, undefined, options);
  }

  async requestWarehouseIntake(id: string, body: WarehouseIntakeRequestInput, options?: RequestOptions): Promise<WarehouseIntake> {
    return this.request<WarehouseIntake>("POST", `/warehouses/intakes/${encodeURIComponent(id)}/request`, body, options);
  }

  async getFinanceReferral(id: string, options?: RequestOptions): Promise<FinanceReferral> {
    return this.request<FinanceReferral>("GET", `/finance/referrals/${encodeURIComponent(id)}`, undefined, options);
  }

  async createFinanceReferral(body: CreateFinanceReferralInput, options?: RequestOptions): Promise<FinanceReferral> {
    return this.request<FinanceReferral>("POST", `/finance/referrals`, body, options);
  }

  async listSupportCases(options?: RequestOptions): Promise<SupportCaseList> {
    return this.request<SupportCaseList>("GET", `/support/cases`, undefined, options);
  }

  async createSupportCase(body: CreateSupportCaseInput, options?: RequestOptions): Promise<SupportCase> {
    return this.request<SupportCase>("POST", `/support/cases`, body, options);
  }

}

export const apiClient = new KhetRaahApiClient();
