/* eslint-disable */
// AUTO-GENERATED FROM contracts/openapi/khetraah.v1.openapi.json — DO NOT EDIT MANUALLY.

export type AcceptPlanRevisionRequest = {
  expected_version: number;
  snapshot_hash: string;
};

export type ActorKind = "FARMER" | "PROVIDER" | "OPS" | "REVIEWER" | "SYSTEM" | "AI_PROPOSAL";

export type ActorRef = {
  kind: ActorKind;
  ref: string;
};

export type AggregateType = "IDENTITY" | "CONSENT" | "PLAN" | "TASK" | "QUOTE" | "BOOKING" | "PROVIDER" | "CAPACITY" | "BATCH" | "SOIL" | "SEED" | "WAREHOUSE" | "RECEIPT" | "FINANCE" | "PAYMENT" | "SUPPORT" | "MEDIA" | "SOURCE" | "NOTIFICATION";

export type AvailabilitySlotResponse = {
  capacity: number;
  reserved: number;
  slot_id: string;
  window: TimeWindowDto;
};

export type AvailabilitySnapshotDto = {
  observed_at: string;
  source: string;
  status: string;
};

export type BatchResponse = {
  batch_id: string;
  equipment_id: string;
  status: string;
  total_dispatch_fee_paise: number;
};

export type BookingActionRequest = {
  actual_quantity?: null | MeasuredQuantityDto;
  evidence_media_id?: string | null;
  expected_version: number;
  job_code?: string | null;
  proposed_window?: null | TimeWindowDto;
  reason?: string | null;
};

export type BookingEvent = "CONFIRM_QUOTE" | "ACCEPT" | "EXPIRE" | "DECLINE" | "RESCHEDULE" | "BREAKDOWN_CANCEL" | "BREAKDOWN_PARTIAL_COMPLETION" | "ARRIVE_START" | "SUBMIT_WORK_EVIDENCE" | "ACKNOWLEDGE_BOTH_PARTIES" | "DISPUTE";

export type BookingResponse = {
  booking_id: string;
  hold_expires_at?: string | null;
  next?: string | null;
  provider_confirmed: boolean;
  status: BookingState;
  version: number;
};

export type BookingState = "QUOTED" | "HELD" | "AWAIT_PROVIDER" | "CONFIRMED" | "EXPIRED" | "DECLINED" | "REVISION_PENDING" | "IN_SERVICE" | "COMPLETION_PENDING" | "COMPLETED" | "CANCELLED" | "DISPUTED";

export type CashAckRequest = {
  amount_paise: number;
  invoice_id: string;
  party_role: string;
};

export type ConfirmQuoteRequest = {
  acknowledged_total_paise: number;
  confirm_scope: string;
  consent_id: string;
  expected_revision: number;
  plan_revision: number;
  terms_hash: string;
};

export type ConsentResponse = {
  consent_id: string;
  expires_at?: string | null;
  field_list: Array<string>;
  issued_at: string;
  policy_version: string;
  purpose: string;
  recipient_ref: string;
  scope_hash: string;
  status: string;
};

export type CreateBatchRequest = {
  allocation_mode: string;
  equipment_id: string;
  operation: string;
  total_dispatch_fee_paise: number;
};

export type CreateConsentRequest = {
  expires_at?: string | null;
  field_list: Array<string>;
  locale: string;
  policy_version: string;
  purpose: string;
  recipient_ref: string;
};

export type CreateCrewRequest = {
  default_capacity: number;
  name: string;
  skills: Array<string>;
};

export type CreateFarmRequest = {
  label: string;
  location_precision: string;
  village_id?: string | null;
};

export type CreateIntakeRequest = {
  commodity: string;
  declared_quantity: MeasuredQuantityDto;
  warehouse_id: string;
};

export type CreateMachineRequest = {
  asset_code: string;
  implement_details?: string | null;
  operation_kind: string;
};

export type CreateMaintenanceRequest = {
  machine_id: string;
  reason: string;
  window: TimeWindowDto;
};

export type CreatePlanRequest = {
  budget_paise: number;
  plot_id: string;
  season_id: string;
};

export type CreatePlotRequest = {
  area_original: MeasuredQuantityDto;
  farm_id: string;
  label: string;
  location_precision: string;
  precise_location_consent_id?: string | null;
};

export type CreateRateCardRequest = {
  basis: PriceBasis;
  operation: string;
  policy_version: string;
  rate_paise: number;
  service_fee_paise: number;
  transport_fee_paise: number;
};

export type CreateReferralRequest = {
  acknowledge_offer_terms_hash: string;
  consent_id: string;
  offer_id: string;
  offer_version: number;
  receipt_id: string;
  recipient_ref: string;
};

export type CreateSeasonRequest = {
  budget_paise: number;
  crop_declared: string;
  plot_id: string;
  season_code: string;
};

export type CreateSeedCheckRequest = {
  lot_number?: string | null;
  media_id?: string | null;
  tag_identifier?: string | null;
};

export type CreateSoilReportRequest = {
  crop_declared: string;
  media_id: string;
  plot_id: string;
};

export type CreateSupportCaseRequest = {
  severity: string;
  summary: string;
  task_id?: string | null;
};

export type CreateTaskRequest = {
  expected_plan_revision: number;
  latest_finish?: string | null;
  operation: string;
  quantity?: null | MeasuredQuantityDto;
  skill: string;
  window?: null | TimeWindowDto;
};

export type CrewResponse = {
  crew_id: string;
  default_capacity: number;
  name: string;
  row_version: number;
};

export type Currency = "INR";

export type CursorPage_AvailabilitySlotResponse = {
  items: Array<{
  capacity: number;
  reserved: number;
  slot_id: string;
  window: TimeWindowDto;
}>;
  limit: number;
  next_cursor?: string | null;
};

export type CursorPage_ConsentResponse = {
  items: Array<{
  consent_id: string;
  expires_at?: string | null;
  field_list: Array<string>;
  issued_at: string;
  policy_version: string;
  purpose: string;
  recipient_ref: string;
  scope_hash: string;
  status: string;
}>;
  limit: number;
  next_cursor?: string | null;
};

export type CursorPage_CrewResponse = {
  items: Array<{
  crew_id: string;
  default_capacity: number;
  name: string;
  row_version: number;
}>;
  limit: number;
  next_cursor?: string | null;
};

export type CursorPage_FarmResponse = {
  items: Array<{
  id: string;
  label: string;
  location_precision: string;
  row_version: number;
}>;
  limit: number;
  next_cursor?: string | null;
};

export type CursorPage_LenderOfferResponse = {
  items: Array<{
  apr_bps: number;
  kfs_hash: string;
  max_amount_paise: number;
  offer_id: string;
  offer_version: number;
  regulated_entity_name: string;
  valid_until: string;
}>;
  limit: number;
  next_cursor?: string | null;
};

export type CursorPage_MachineResponse = {
  items: Array<{
  asset_code: string;
  machine_id: string;
  operation_kind: string;
  row_version: number;
}>;
  limit: number;
  next_cursor?: string | null;
};

export type CursorPage_MaintenanceResponse = {
  items: Array<{
  machine_id: string;
  maintenance_id: string;
  status: string;
  window: TimeWindowDto;
}>;
  limit: number;
  next_cursor?: string | null;
};

export type CursorPage_PlanResponse = {
  items: Array<{
  cost: PlanCostSummary;
  plan_id: string;
  proposed_revision?: null | ProposedRevisionSummary;
  revision: number;
  status: PlanStatus;
  tasks: Array<PlanTaskSummary>;
}>;
  limit: number;
  next_cursor?: string | null;
};

export type CursorPage_PlotResponse = {
  items: Array<{
  area_original: MeasuredQuantityDto;
  conversion_version: string;
  farm_id: string;
  id: string;
  label: string;
  location_precision: string;
  normalized_area_ha: string;
  row_version: number;
}>;
  limit: number;
  next_cursor?: string | null;
};

export type CursorPage_QuoteResponse = {
  items: Array<{
  availability: AvailabilitySnapshotDto;
  currency: Currency;
  expires_at: string;
  lines: Array<QuoteLineDto>;
  price_type: string;
  provider_ref: string;
  quote_id: string;
  revision: number;
  state: QuoteState;
  task_id: string;
  terms_hash: string;
  terms_version: string;
  total_paise: number;
}>;
  limit: number;
  next_cursor?: string | null;
};

export type CursorPage_RateCardResponse = {
  items: Array<{
  basis: PriceBasis;
  operation: string;
  policy_version: string;
  rate_card_id: string;
  rate_paise: number;
}>;
  limit: number;
  next_cursor?: string | null;
};

export type CursorPage_SeasonResponse = {
  items: Array<{
  budget_paise: number;
  crop_declared: string;
  id: string;
  plot_id: string;
  row_version: number;
  season_code: string;
}>;
  limit: number;
  next_cursor?: string | null;
};

export type CursorPage_SupportCaseResponse = {
  items: Array<{
  case_id: string;
  row_version: number;
  severity: string;
  sla_due_at: string;
  state: SupportCaseState;
}>;
  limit: number;
  next_cursor?: string | null;
};

export type CursorPage_Value = {
  items: Array<unknown>;
  limit: number;
  next_cursor?: string | null;
};

export type CursorPage_WarehouseOptionDto = {
  items: Array<{
  action_mode: string;
  available_kg: string;
  capacity_fresh: boolean;
  name: string;
  warehouse_id: string;
}>;
  limit: number;
  next_cursor?: string | null;
};

export type EventEnvelope = {
  account_id?: string | null;
  actor: ActorRef;
  aggregate_id: string;
  aggregate_type: AggregateType;
  aggregate_version: number;
  causation_id?: string | null;
  consent_refs?: Array<string>;
  correlation_id?: string | null;
  event_id: string;
  event_type: EventType;
  evidence_refs?: Array<string>;
  occurred_at: string;
  payload: EventPayload;
  producer?: string;
  schema_version: number;
  tenant_id?: string | null;
  trace_id?: string | null;
};

export type EventPayload = {
  future_slot_released: boolean;
  reason: string;
} | {
  from_state: string;
  to_state: string;
  total_paise?: number | null;
} | unknown;

export type EventType = "identity.linked" | "identity.revoked" | "consent.granted" | "consent.withdrawn" | "plan.proposed" | "plan.revised" | "task.validated" | "quote.created" | "quote.expired" | "booking.held" | "booking.accepted" | "booking.declined" | "booking.expired" | "booking.cancelled" | "booking.arrived" | "booking.completion_submitted" | "booking.completed" | "booking.disputed" | "provider.breakdown_reported" | "capacity.released" | "batch.proposed" | "batch.member_confirmed" | "soil.extracted" | "soil.corrected" | "soil.reviewed" | "seed.lookup_completed" | "seed.source_unavailable" | "warehouse.intake_accepted" | "warehouse.deposit_verified" | "receipt.status_verified" | "finance.referral_requested" | "finance.referral_submitted" | "finance.referral_status_received" | "finance.referral_withdraw_requested" | "payment.paid" | "payment.refunded" | "payment.reconciled" | "support.opened" | "support.resolved" | "support.appealed" | "media.quarantined" | "media.scanned" | "media.deleted" | "source.published" | "source.revoked" | "notification.sent" | "notification.failed" | "notification.delivered";

export type FarmResponse = {
  id: string;
  label: string;
  location_precision: string;
  row_version: number;
};

export type FieldError = {
  code: string;
  field: string;
  message: string;
};

export type FinanceEvent = "RECORD_CONSENT" | "QUEUE_SUBMISSION" | "MARK_SUBMITTED" | "MARK_DELIVERY_UNKNOWN" | "ENTER_PARTNER_REVIEW" | "REQUEST_MORE_INFO" | "PARTNER_SANCTIONED" | "PARTNER_DECLINED" | "REQUEST_WITHDRAWAL" | "PARTNER_DISBURSED" | "CLOSE";

export type FinanceReferralState = "DRAFT" | "CONSENTED" | "SUBMISSION_PENDING" | "SUBMITTED" | "DELIVERY_UNKNOWN" | "PARTNER_REVIEW" | "MORE_INFO" | "SANCTIONED" | "DECLINED" | "WITHDRAWAL_REQUESTED" | "DISBURSED" | "CLOSED";

export type GoldenAssertion = {
  capacity?: number | null;
  expect: unknown;
  requested?: Array<number> | null;
  step: string;
};

export type GoldenClock = {
  breakdown: string;
  replacement_offer_expiry: string;
  start: string;
  timezone: string;
};

export type GoldenDecisionGate = {
  blocks_decision: string;
  required_evidence_task: string;
  scope: string;
  source: string;
};

export type GoldenDependency = {
  kind: string;
  predecessor: string;
  source: string;
  successor: string;
};

export type GoldenEvidenceBundle = {
  finance: GoldenFinanceEvidence;
  seed: GoldenSeedEvidence;
  soil: GoldenSoilEvidence;
  storage: GoldenStorageEvidence;
};

export type GoldenFarm = {
  budget_paise: number;
  crop_declared: string;
  id: string;
  location_precision: string;
  operator: string;
  plot: GoldenPlot;
  season: string;
};

export type GoldenFinanceEvidence = {
  actual_offers: Array<unknown>;
  expected_action: string;
  regulated_partner_approved: boolean;
  verified_receipt: boolean;
};

export type GoldenMeasuredValue = {
  unit: string;
  value: string;
};

export type GoldenPlot = {
  area_ha: string;
  area_original: GoldenMeasuredValue;
  id: string;
  label: string;
};

export type GoldenProvider = {
  asset?: string | null;
  capacity?: number | null;
  id: string;
  service: string;
  status: string;
};

export type GoldenQuote = {
  end: string;
  feasibility?: string | null;
  id: string;
  lines?: Array<GoldenQuoteLine>;
  price_type?: string | null;
  provider: string;
  revision: number;
  start: string;
  total_paise?: number | null;
};

export type GoldenQuoteLine = {
  amount_paise: number;
  basis?: string | null;
  kind: string;
  quantity?: string | null;
  rate_paise?: number | null;
};

export type GoldenScenarioFixture = {
  assertions: Array<GoldenAssertion>;
  clock: GoldenClock;
  decision_gates: Array<GoldenDecisionGate>;
  dependencies: Array<GoldenDependency>;
  evidence: GoldenEvidenceBundle;
  farm: GoldenFarm;
  fixture_id: string;
  notice: string;
  providers: Array<GoldenProvider>;
  quotes: Array<GoldenQuote>;
  sandbox_only: boolean;
  schema_version: number;
  tasks: Array<GoldenTask>;
};

export type GoldenSeedEvidence = {
  authorized_source_mode: string;
  declared_germination_percent: number;
  expected_state: string;
  lot_label: string;
  physical_authenticity: string;
};

export type GoldenSoilEvidence = {
  crop_declared: string;
  expected_state: string;
  nitrogen_qualifier: string;
  phosphorus_literal: string;
  phosphorus_unit?: string | null;
  recommendation_dose?: string | null;
  sample_plot: string;
};

export type GoldenStorageEvidence = {
  capacity: string;
  declared_quantity: GoldenMeasuredValue;
  expected_action: string;
  normalized_kg: string;
  official_receipt?: string | null;
};

export type GoldenTask = {
  desired_end?: string | null;
  desired_start?: string | null;
  duration_minutes?: number | null;
  id: string;
  latest_finish?: string | null;
  must_precede?: string | null;
  operation: string;
  skill: string;
  worker_count?: number | null;
};

export type HealthResponse = {
  database: string;
  environment: string;
  service: string;
  status: string;
};

export type IdentityLinkRequest = {
  channel: string;
  external_subject: string;
};

export type IdentityLinkResponse = {
  channel: string;
  expires_at?: string | null;
  link_id: string;
  verified: boolean;
};

export type IdentityLinkVerifyRequest = {
  challenge_code: string;
};

export type IntakeActionRequest = {
  assay_grade?: string | null;
  decision?: string | null;
  expected_version: number;
  measured_weight_kg?: string | null;
  reason?: string | null;
};

export type IntakeResponse = {
  intake_id: string;
  normalized_declared_kg: string;
  row_version: number;
  state: StorageIntakeState;
  warehouse_id: string;
};

export type InternalAiRequest = {
  account_id: string;
  locale: string;
  payload: unknown;
  request_id: string;
};

export type InternalAiResponse = {
  business_action_executed: boolean;
  proposal_only: boolean;
  request_id: string;
  result: unknown;
};

export type InternalToolRequest = {
  account_id: string;
  arguments: unknown;
  purpose: string;
};

export type InternalToolResponse = {
  data: unknown;
  read_only: boolean;
  tool_name: string;
};

export type JobStatusResponse = {
  attempts: number;
  job_id: string;
  result?: unknown;
  state: string;
};

export type LabourAllocationState = "HELD" | "ACTIVE" | "RELEASED" | "EXPIRED";

export type LenderOfferResponse = {
  apr_bps: number;
  kfs_hash: string;
  max_amount_paise: number;
  offer_id: string;
  offer_version: number;
  regulated_entity_name: string;
  valid_until: string;
};

export type MachineClaimState = "HELD" | "CONFIRMED" | "IN_SERVICE" | "MAINTENANCE" | "RELEASED" | "EXPIRED";

export type MachineResponse = {
  asset_code: string;
  machine_id: string;
  operation_kind: string;
  row_version: number;
};

export type MaintenanceResponse = {
  machine_id: string;
  maintenance_id: string;
  status: string;
  window: TimeWindowDto;
};

export type MeasuredQuantityDto = {
  unit: Unit;
  value: string;
};

export type MediaCompleteRequest = {
  sha256_hash: string;
};

export type MediaInitRequest = {
  mime_type: string;
  purpose: string;
  sha256_hash: string;
  size_bytes: number;
};

export type MediaInitResponse = {
  expires_at: string;
  media_id: string;
  upload_url: string;
};

export type MediaResponse = {
  media_id: string;
  mime_type: string;
  purpose: string;
  scan_status: string;
  size_bytes: number;
};

export type NonNegativePaise = number;

export type OfficialReceiptResponse = {
  lien_status: string;
  receipt_id: string;
  receipt_ref: string;
  repository_id: string;
  state: OfficialReceiptState;
};

export type OfficialReceiptState = "RECEIPT_PENDING" | "SOURCE_ISSUED" | "VERIFIED" | "PLEDGED" | "UNPLEDGED" | "INVALID";

export type OpsDecisionRequest = {
  decision: string;
  expected_version: number;
  reason: string;
  target_id: string;
};

export type OpsDecisionResponse = {
  audit_id: string;
  decision: string;
  target_id: string;
};

export type OtpChallengeResponse = {
  attempts_remaining: number;
  challenge_id: string;
  expires_at: string;
};

export type OtpRequest = {
  channel: string;
  contact: string;
  locale: string;
  purpose: string;
};

export type OtpVerifyRequest = {
  challenge_id: string;
  code: string;
};

export type Paise = number;

export type PaymentCheckoutRequest = {
  amount_paise: number;
  invoice_id: string;
};

export type PaymentEvent = "START_CHECKOUT" | "PSP_CONFIRMED_PAID" | "PSP_FAILED" | "EXPIRE" | "INITIATE_REFUND" | "PSP_CONFIRMED_REFUND" | "PSP_REFUND_FAILED";

export type PaymentResponse = {
  amount_paise: number;
  currency: Currency;
  invoice_id: string;
  payment_id: string;
  state: PaymentState;
};

export type PaymentState = "CREATED" | "PENDING" | "PAID" | "FAILED" | "EXPIRED" | "REFUND_PENDING" | "REFUNDED" | "REFUND_FAILED";

export type PlanCostSummary = {
  actual_paid_paise: number;
  budget_paise: number;
  committed_paise: number;
  forecast_is_estimate: boolean;
  forecast_paise: number;
};

export type PlanResponse = {
  cost: PlanCostSummary;
  plan_id: string;
  proposed_revision?: null | ProposedRevisionSummary;
  revision: number;
  status: PlanStatus;
  tasks: Array<PlanTaskSummary>;
};

export type PlanStatus = "DRAFT" | "PROPOSED" | "PARTIALLY_COMMITTED" | "ALL_COMMITTED" | "COMPLETED" | "CANCELLED";

export type PlanTaskEvent = "VALIDATE_DRAFT" | "OPTIONS_AVAILABLE" | "NO_OPTIONS_AVAILABLE" | "FARMER_CONFIRMED_QUOTE" | "PROVIDER_ACCEPTED" | "PROVIDER_DECLINED_OR_EXPIRED" | "START_SERVICE" | "SUBMIT_WORK_EVIDENCE" | "BOTH_PARTIES_ACKNOWLEDGED" | "CANCEL" | "OPEN_DISPUTE";

export type PlanTaskState = "DRAFT" | "NEEDS_DETAIL" | "READY_TO_SEARCH" | "AWAITING_FARMER" | "NOT_AVAILABLE" | "AWAITING_PROVIDER" | "CONFIRMED" | "IN_SERVICE" | "COMPLETION_PENDING" | "COMPLETED" | "CANCELLED" | "REVIEW_PENDING" | "DISPUTED";

export type PlanTaskSummary = {
  next?: string | null;
  operation: string;
  quote_delta_paise?: number | null;
  risk: RiskOverlay;
  skill: string;
  state: PlanTaskState;
  task_id: string;
};

export type PlotResponse = {
  area_original: MeasuredQuantityDto;
  conversion_version: string;
  farm_id: string;
  id: string;
  label: string;
  location_precision: string;
  normalized_area_ha: string;
  row_version: number;
};

export type PriceBasis = "worker_day" | "hour" | "acre" | "job" | "fixed";

export type PrivacyRequestCreate = {
  details?: string | null;
  request_type: string;
};

export type PrivacyRequestResponse = {
  created_at: string;
  request_id: string;
  request_type: string;
  status: string;
};

export type ProblemDetails = {
  code: string;
  detail: string;
  errors?: Array<FieldError> | null;
  next?: string | null;
  retry_after?: number | null;
  retryable?: boolean;
  status: number;
  title: string;
  trace_id: string;
  type: string;
};

export type ProfileResponse = {
  account_id: string;
  display_name?: string | null;
  locale: string;
  row_version: number;
  status: string;
  timezone: string;
};

export type ProposeBatchMemberRequest = {
  allocated_fee_paise: number;
  sequence_order: number;
};

export type ProposedRevisionSummary = {
  id: string;
  requires_explicit_confirmation: boolean;
};

export type Quantity = string;

export type QueuedJobResponse = {
  business_action_executed: boolean;
  job_id: string;
  poll_after_ms: number;
  state: string;
};

export type QuoteLineDto = {
  amount_paise: number;
  basis?: null | PriceBasis;
  label: string;
  quantity?: string | null;
  rate_paise?: number | null;
};

export type QuoteResponse = {
  availability: AvailabilitySnapshotDto;
  currency: Currency;
  expires_at: string;
  lines: Array<QuoteLineDto>;
  price_type: string;
  provider_ref: string;
  quote_id: string;
  revision: number;
  state: QuoteState;
  task_id: string;
  terms_hash: string;
  terms_version: string;
  total_paise: number;
};

export type QuoteState = "OFFERED" | "HELD" | "ACCEPTED" | "EXPIRED" | "SUPERSEDED" | "DECLINED";

export type RateCardResponse = {
  basis: PriceBasis;
  operation: string;
  policy_version: string;
  rate_card_id: string;
  rate_paise: number;
};

export type ReceiptEvent = "RECORD_SOURCE_ISSUED" | "VERIFY_FROM_REPOSITORY" | "MARK_PLEDGED" | "MARK_UNPLEDGED" | "INVALIDATE";

export type ReferralResponse = {
  funds_handled_by_platform: boolean;
  partner_confirmed: boolean;
  referral_id: string;
  status: FinanceReferralState;
};

export type RefundRequest = {
  amount_paise: number;
  reason: string;
};

export type RiskOverlay = "NONE" | "SUPPLY_RISK" | "PREDECESSOR_RISK" | "SOURCE_STALE" | "SOURCE_UNCERTAIN" | "DEADLINE_RISK" | "BUDGET_RISK" | "SAFETY_REVIEW" | "UNKNOWN_END";

export type RuntimeEnvironment = "development" | "test" | "staging" | "production";

export type SearchOptionsRequest = {
  sort_by?: string | null;
  window?: null | TimeWindowDto;
};

export type SeasonResponse = {
  budget_paise: number;
  crop_declared: string;
  id: string;
  plot_id: string;
  row_version: number;
  season_code: string;
};

export type SeedCheckResponse = {
  authoritative_match: boolean;
  check_id: string;
  next?: string | null;
  physical_authenticity: string;
  status: SeedCheckState;
};

export type SeedCheckState = "EXTRACTED" | "LOOKUP_PENDING" | "MATCH_FOUND" | "MISMATCH" | "NO_RECORD" | "SOURCE_UNAVAILABLE" | "UNREADABLE" | "REVIEW_PENDING";

export type SeedEvent = "START_LOOKUP" | "RECORD_MATCH" | "RECORD_MISMATCH" | "RECORD_NOT_FOUND" | "MARK_SOURCE_UNAVAILABLE" | "MARK_UNREADABLE" | "ESCALATE_REVIEW";

export type SeedReviewRequest = {
  expected_version: number;
  reason: string;
};

export type SendMessageRequest = {
  attachment_ref?: string | null;
  client_event_id: string;
  kind: string;
  locale: string;
  plan_id?: string | null;
  text?: string | null;
};

export type SessionResponse = {
  account_id: string;
  auth_level: string;
  expires_at: string;
  session_id: string;
};

export type SoilCorrectionRequest = {
  expected_version: number;
  literal_value: string;
  parameter_code: string;
  unit?: string | null;
};

export type SoilEvent = "SCAN_CLEAN" | "SCAN_FAILED" | "EXTRACTION_COMPLETED" | "AMBIGUOUS_UNIT_DETECTED" | "SUBMIT_FOR_REVIEW" | "APPROVE" | "MARK_INCOMPLETE" | "REJECT";

export type SoilReportResponse = {
  plot_id: string;
  recommendation_released: boolean;
  report_id: string;
  row_version: number;
  state: SoilReportState;
};

export type SoilReportState = "UPLOADED" | "SCANNED" | "EXTRACTED" | "NEEDS_CORRECTION" | "REVIEW_PENDING" | "APPROVED" | "INCOMPLETE" | "REJECTED" | "FAILED";

export type SoilReviewDecisionRequest = {
  decision: string;
  expected_version: number;
  reason: string;
  source_reference: string;
};

export type StorageIntakeEvent = "CONFIRM_APPOINTMENT" | "MARK_ARRIVED" | "RECORD_ASSAY" | "ACCEPT_DEPOSIT" | "REJECT_DEPOSIT" | "MARK_STORED" | "RELEASE";

export type StorageIntakeState = "REQUESTED" | "APPOINTMENT_CONFIRMED" | "ARRIVED" | "ASSAYED" | "DEPOSIT_ACCEPTED" | "DEPOSIT_REJECTED" | "STORED" | "RELEASED";

export type SupportActionRequest = {
  assignee_id?: string | null;
  decision?: string | null;
  expected_version: number;
  reason: string;
};

export type SupportCaseEvent = "ASSIGN" | "START_REVIEW" | "WAIT_FOR_PARTY" | "RESOLVE" | "APPEAL" | "CLOSE";

export type SupportCaseResponse = {
  case_id: string;
  row_version: number;
  severity: string;
  sla_due_at: string;
  state: SupportCaseState;
};

export type SupportCaseState = "OPEN" | "ASSIGNED" | "REVIEW" | "WAITING_PARTY" | "RESOLVED" | "APPEALED" | "CLOSED";

export type TimeWindow = {
  end: string;
  start: string;
};

export type TimeWindowDto = {
  end: string;
  start: string;
};

export type Unit = "acre" | "ha" | "kg" | "quintal" | "worker_day" | "hour" | "job";

export type UpdatePlotRequest = {
  area_original?: null | MeasuredQuantityDto;
  expected_version: number;
  label?: string | null;
};

export type UpdateProfileRequest = {
  display_name?: string | null;
  expected_version: number;
  locale?: string | null;
  timezone?: string | null;
};

export type UpsertAvailabilityRequest = {
  capacity?: number | null;
  resource_id: string;
  resource_kind: string;
  window: TimeWindowDto;
};

export type WarehouseOptionDto = {
  action_mode: string;
  available_kg: string;
  capacity_fresh: boolean;
  name: string;
  warehouse_id: string;
};

export type WebhookAckResponse = {
  inbound_event_id: string;
  status: string;
};

export type WithdrawConsentRequest = {
  reason: string;
};

export type WithdrawReferralRequest = {
  expected_version: number;
  reason: string;
};

export interface ApiOperations {
  "POST /api/v1/auth/logout": { request: void; response: void };
  "POST /api/v1/auth/otp/request": { request: OtpRequest; response: OtpChallengeResponse };
  "POST /api/v1/auth/otp/verify": { request: OtpVerifyRequest; response: SessionResponse };
  "POST /api/v1/batches": { request: CreateBatchRequest; response: BatchResponse };
  "GET /api/v1/batches/{id}": { request: void; response: BatchResponse };
  "POST /api/v1/batches/{id}/members/{task}/propose": { request: ProposeBatchMemberRequest; response: BatchResponse };
  "POST /api/v1/bookings/{id}/accept": { request: BookingActionRequest; response: BookingResponse };
  "POST /api/v1/bookings/{id}/acknowledge": { request: BookingActionRequest; response: BookingResponse };
  "POST /api/v1/bookings/{id}/arrive": { request: BookingActionRequest; response: BookingResponse };
  "POST /api/v1/bookings/{id}/cancel": { request: BookingActionRequest; response: BookingResponse };
  "POST /api/v1/bookings/{id}/complete": { request: BookingActionRequest; response: BookingResponse };
  "POST /api/v1/bookings/{id}/decline": { request: BookingActionRequest; response: BookingResponse };
  "POST /api/v1/bookings/{id}/dispute": { request: BookingActionRequest; response: BookingResponse };
  "POST /api/v1/bookings/{id}/reschedule": { request: BookingActionRequest; response: BookingResponse };
  "POST /api/v1/cash/ack": { request: CashAckRequest; response: PaymentResponse };
  "GET /api/v1/consents": { request: void; response: CursorPage_ConsentResponse };
  "POST /api/v1/consents": { request: CreateConsentRequest; response: ConsentResponse };
  "POST /api/v1/consents/{id}/withdraw": { request: WithdrawConsentRequest; response: ConsentResponse };
  "POST /api/v1/conversations/{id}/messages": { request: SendMessageRequest; response: QueuedJobResponse };
  "GET /api/v1/farms": { request: void; response: CursorPage_FarmResponse };
  "POST /api/v1/farms": { request: CreateFarmRequest; response: FarmResponse };
  "GET /api/v1/finance/offers": { request: void; response: CursorPage_LenderOfferResponse };
  "GET /api/v1/health/live": { request: void; response: HealthResponse };
  "GET /api/v1/health/ready": { request: void; response: HealthResponse };
  "POST /api/v1/identity-links": { request: IdentityLinkRequest; response: IdentityLinkResponse };
  "DELETE /api/v1/identity-links/{id}": { request: void; response: void };
  "POST /api/v1/identity-links/{id}/verify": { request: IdentityLinkVerifyRequest; response: IdentityLinkResponse };
  "POST /api/v1/intakes": { request: CreateIntakeRequest; response: IntakeResponse };
  "POST /api/v1/intakes/{id}/accept": { request: IntakeActionRequest; response: IntakeResponse };
  "POST /api/v1/intakes/{id}/assay": { request: IntakeActionRequest; response: IntakeResponse };
  "POST /api/v1/intakes/{id}/decision": { request: IntakeActionRequest; response: IntakeResponse };
  "GET /api/v1/jobs/{id}": { request: void; response: JobStatusResponse };
  "GET /api/v1/me": { request: void; response: ProfileResponse };
  "PATCH /api/v1/me": { request: UpdateProfileRequest; response: ProfileResponse };
  "POST /api/v1/media/init": { request: MediaInitRequest; response: MediaInitResponse };
  "GET /api/v1/media/{id}": { request: void; response: MediaResponse };
  "POST /api/v1/media/{id}/complete": { request: MediaCompleteRequest; response: MediaResponse };
  "GET /api/v1/metrics": { request: void; response: void };
  "GET /api/v1/ops/audit": { request: void; response: CursorPage_Value };
  "POST /api/v1/ops/feature-flags/decide": { request: OpsDecisionRequest; response: OpsDecisionResponse };
  "POST /api/v1/ops/provider/decide": { request: OpsDecisionRequest; response: OpsDecisionResponse };
  "GET /api/v1/ops/queues": { request: void; response: CursorPage_SupportCaseResponse };
  "POST /api/v1/ops/source/decide": { request: OpsDecisionRequest; response: OpsDecisionResponse };
  "POST /api/v1/payments/checkout": { request: PaymentCheckoutRequest; response: PaymentResponse };
  "GET /api/v1/payments/{id}": { request: void; response: PaymentResponse };
  "POST /api/v1/payments/{id}/refunds": { request: RefundRequest; response: PaymentResponse };
  "GET /api/v1/plans": { request: void; response: CursorPage_PlanResponse };
  "POST /api/v1/plans": { request: CreatePlanRequest; response: PlanResponse };
  "GET /api/v1/plans/{id}": { request: void; response: PlanResponse };
  "POST /api/v1/plans/{id}/revisions/{rev}/accept": { request: AcceptPlanRevisionRequest; response: PlanResponse };
  "POST /api/v1/plans/{id}/tasks": { request: CreateTaskRequest; response: PlanTaskSummary };
  "GET /api/v1/plots": { request: void; response: CursorPage_PlotResponse };
  "POST /api/v1/plots": { request: CreatePlotRequest; response: PlotResponse };
  "PATCH /api/v1/plots/{id}": { request: UpdatePlotRequest; response: PlotResponse };
  "POST /api/v1/privacy/requests": { request: PrivacyRequestCreate; response: PrivacyRequestResponse };
  "GET /api/v1/providers/availability": { request: void; response: CursorPage_AvailabilitySlotResponse };
  "POST /api/v1/providers/availability": { request: UpsertAvailabilityRequest; response: AvailabilitySlotResponse };
  "GET /api/v1/providers/crews": { request: void; response: CursorPage_CrewResponse };
  "POST /api/v1/providers/crews": { request: CreateCrewRequest; response: CrewResponse };
  "GET /api/v1/providers/machines": { request: void; response: CursorPage_MachineResponse };
  "POST /api/v1/providers/machines": { request: CreateMachineRequest; response: MachineResponse };
  "GET /api/v1/providers/maintenance": { request: void; response: CursorPage_MaintenanceResponse };
  "POST /api/v1/providers/maintenance": { request: CreateMaintenanceRequest; response: MaintenanceResponse };
  "GET /api/v1/providers/rate-cards": { request: void; response: CursorPage_RateCardResponse };
  "POST /api/v1/providers/rate-cards": { request: CreateRateCardRequest; response: RateCardResponse };
  "GET /api/v1/quotes/{id}": { request: void; response: QuoteResponse };
  "POST /api/v1/quotes/{id}/confirm": { request: ConfirmQuoteRequest; response: BookingResponse };
  "GET /api/v1/receipts/{id}": { request: void; response: OfficialReceiptResponse };
  "POST /api/v1/referrals": { request: CreateReferralRequest; response: ReferralResponse };
  "GET /api/v1/referrals/{id}": { request: void; response: ReferralResponse };
  "POST /api/v1/referrals/{id}/withdraw": { request: WithdrawReferralRequest; response: ReferralResponse };
  "GET /api/v1/seasons": { request: void; response: CursorPage_SeasonResponse };
  "POST /api/v1/seasons": { request: CreateSeasonRequest; response: SeasonResponse };
  "POST /api/v1/seed/checks": { request: CreateSeedCheckRequest; response: SeedCheckResponse };
  "GET /api/v1/seed/{id}": { request: void; response: SeedCheckResponse };
  "POST /api/v1/seed/{id}/recheck": { request: void; response: SeedCheckResponse };
  "POST /api/v1/seed/{id}/review": { request: SeedReviewRequest; response: SeedCheckResponse };
  "POST /api/v1/soil/reports": { request: CreateSoilReportRequest; response: SoilReportResponse };
  "GET /api/v1/soil/{id}": { request: void; response: SoilReportResponse };
  "POST /api/v1/soil/{id}/correct": { request: SoilCorrectionRequest; response: SoilReportResponse };
  "POST /api/v1/soil/{id}/decision": { request: SoilReviewDecisionRequest; response: SoilReportResponse };
  "POST /api/v1/soil/{id}/submit-review": { request: void; response: SoilReportResponse };
  "POST /api/v1/support/cases": { request: CreateSupportCaseRequest; response: SupportCaseResponse };
  "GET /api/v1/support/cases/{id}": { request: void; response: SupportCaseResponse };
  "POST /api/v1/support/{id}/appeal": { request: SupportActionRequest; response: SupportCaseResponse };
  "POST /api/v1/support/{id}/assign": { request: SupportActionRequest; response: SupportCaseResponse };
  "POST /api/v1/support/{id}/review": { request: SupportActionRequest; response: SupportCaseResponse };
  "GET /api/v1/tasks/{id}/options": { request: void; response: CursorPage_QuoteResponse };
  "POST /api/v1/tasks/{id}/options": { request: SearchOptionsRequest; response: CursorPage_QuoteResponse };
  "GET /api/v1/warehouses/options": { request: void; response: CursorPage_WarehouseOptionDto };
  "POST /api/v1/webhooks/{provider}": { request: void; response: WebhookAckResponse };
  "POST /internal/ai/compose": { request: InternalAiRequest; response: InternalAiResponse };
  "POST /internal/ai/extract": { request: InternalAiRequest; response: InternalAiResponse };
  "POST /internal/ai/interpret": { request: InternalAiRequest; response: InternalAiResponse };
  "POST /internal/ai/stt": { request: InternalAiRequest; response: InternalAiResponse };
  "POST /internal/ai/tts": { request: InternalAiRequest; response: InternalAiResponse };
  "POST /internal/tools/{name}": { request: InternalToolRequest; response: InternalToolResponse };
}

export class KhetRaahProblemError extends Error {
  public readonly problem: ProblemDetails;
  public readonly status: number;

  constructor(problem: ProblemDetails) {
    super(`[${problem.status} ${problem.code}] ${problem.detail}`);
    this.name = "KhetRaahProblemError";
    this.problem = problem;
    this.status = problem.status;
  }
}

export interface RequestOptions {
  idempotencyKey?: string;
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

export class KhetRaahApiClient {
  private readonly baseUrl: string;

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
  }

  async request<K extends keyof ApiOperations>(
    operation: K,
    pathParams: Record<string, string | number>,
    body?: ApiOperations[K]["request"],
    options?: RequestOptions,
  ): Promise<ApiOperations[K]["response"]> {
    const opStr = String(operation);
    const spaceIdx = opStr.indexOf(" ");
    const method = opStr.slice(0, spaceIdx);
    let route = opStr.slice(spaceIdx + 1);
    for (const [k, v] of Object.entries(pathParams)) {
      route = route.replace(`{${k}}`, encodeURIComponent(String(v)));
    }

    const headers: Record<string, string> = {
      Accept: "application/json, application/problem+json",
      ...(options?.headers ?? {}),
    };
    if (body !== undefined) {
      headers["Content-Type"] = "application/json";
    }
    if (options?.idempotencyKey) {
      headers["Idempotency-Key"] = options.idempotencyKey;
    }

    const response = await fetch(`${this.baseUrl}${route}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: options?.signal,
    });

    if (!response.ok) {
      const problem = (await response.json()) as ProblemDetails;
      throw new KhetRaahProblemError(problem);
    }

    if (response.status === 204) {
      return undefined as ApiOperations[K]["response"];
    }
    return (await response.json()) as ApiOperations[K]["response"];
  }
}
