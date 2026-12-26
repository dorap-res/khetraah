#![allow(dead_code)]

use crate::events::{ActorKind, ActorRef, AggregateType, EventEnvelope, EventPayload, EventType};
use crate::golden::GoldenScenarioFixture;
use crate::http::*;
use crate::problem::{FieldError, ProblemDetails};
use khetraah_domain::{
    BookingEvent, BookingState, Currency, FinanceEvent, FinanceReferralState,
    LabourAllocationState, MachineClaimState, NonNegativePaise, OfficialReceiptState, Paise,
    PaymentEvent, PaymentState, PlanStatus, PlanTaskEvent, PlanTaskState, PriceBasis, Quantity,
    QuoteState, ReceiptEvent, RiskOverlay, RuntimeEnvironment, SeedCheckState, SeedEvent,
    SoilEvent, SoilReportState, StorageIntakeEvent, StorageIntakeState, SupportCaseEvent,
    SupportCaseState, TimeWindow, Unit,
};
use utoipa::OpenApi;

// ============================================================================
// OpenAPI Path Specifications (Buildbook Section 4 Complete Inventory)
// ============================================================================

// --- Auth & Identity ---
#[utoipa::path(post, path = "/api/v1/auth/otp/request", tag = "auth", request_body = OtpRequest,
    responses((status = 200, body = OtpChallengeResponse), (status = 422, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn auth_otp_request() {}

#[utoipa::path(post, path = "/api/v1/auth/otp/verify", tag = "auth", request_body = OtpVerifyRequest,
    responses((status = 200, body = SessionResponse), (status = 422, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn auth_otp_verify() {}

#[utoipa::path(post, path = "/api/v1/auth/logout", tag = "auth",
    responses((status = 204), (status = 501, body = ProblemDetails)))]
fn auth_logout() {}

#[utoipa::path(get, path = "/api/v1/me", tag = "identity",
    responses((status = 200, body = ProfileResponse), (status = 501, body = ProblemDetails)))]
fn get_me() {}

#[utoipa::path(patch, path = "/api/v1/me", tag = "identity", request_body = UpdateProfileRequest,
    responses((status = 200, body = ProfileResponse), (status = 409, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn patch_me() {}

#[utoipa::path(post, path = "/api/v1/identity-links", tag = "identity", request_body = IdentityLinkRequest,
    responses((status = 201, body = IdentityLinkResponse), (status = 422, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn create_identity_link() {}

#[utoipa::path(post, path = "/api/v1/identity-links/{id}/verify", tag = "identity", params(("id" = String, Path)), request_body = IdentityLinkVerifyRequest,
    responses((status = 200, body = IdentityLinkResponse), (status = 422, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn verify_identity_link() {}

#[utoipa::path(delete, path = "/api/v1/identity-links/{id}", tag = "identity", params(("id" = String, Path)),
    responses((status = 204), (status = 501, body = ProblemDetails)))]
fn delete_identity_link() {}

// --- Consents & Privacy ---
#[utoipa::path(get, path = "/api/v1/consents", tag = "consents",
    responses((status = 200, body = CursorPage<ConsentResponse>), (status = 501, body = ProblemDetails)))]
fn list_consents() {}

#[utoipa::path(post, path = "/api/v1/consents", tag = "consents", request_body = CreateConsentRequest,
    responses((status = 201, body = ConsentResponse), (status = 422, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn create_consent() {}

#[utoipa::path(post, path = "/api/v1/consents/{id}/withdraw", tag = "consents", params(("id" = String, Path)), request_body = WithdrawConsentRequest,
    responses((status = 200, body = ConsentResponse), (status = 501, body = ProblemDetails)))]
fn withdraw_consent() {}

#[utoipa::path(post, path = "/api/v1/privacy/requests", tag = "consents", request_body = PrivacyRequestCreate,
    responses((status = 201, body = PrivacyRequestResponse), (status = 422, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn create_privacy_request() {}

// --- Farms, Plots, Seasons ---
#[utoipa::path(get, path = "/api/v1/farms", tag = "farm",
    responses((status = 200, body = CursorPage<FarmResponse>), (status = 501, body = ProblemDetails)))]
fn list_farms() {}

#[utoipa::path(post, path = "/api/v1/farms", tag = "farm", request_body = CreateFarmRequest,
    responses((status = 201, body = FarmResponse), (status = 422, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn create_farm() {}

#[utoipa::path(get, path = "/api/v1/plots", tag = "farm",
    responses((status = 200, body = CursorPage<PlotResponse>), (status = 501, body = ProblemDetails)))]
fn list_plots() {}

#[utoipa::path(post, path = "/api/v1/plots", tag = "farm", request_body = CreatePlotRequest,
    responses((status = 201, body = PlotResponse), (status = 422, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn create_plot() {}

#[utoipa::path(patch, path = "/api/v1/plots/{id}", tag = "farm", params(("id" = String, Path)), request_body = UpdatePlotRequest,
    responses((status = 200, body = PlotResponse), (status = 409, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn patch_plot() {}

#[utoipa::path(get, path = "/api/v1/seasons", tag = "farm",
    responses((status = 200, body = CursorPage<SeasonResponse>), (status = 501, body = ProblemDetails)))]
fn list_seasons() {}

#[utoipa::path(post, path = "/api/v1/seasons", tag = "farm", request_body = CreateSeasonRequest,
    responses((status = 201, body = SeasonResponse), (status = 422, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn create_season() {}

// --- Conversations & Jobs ---
#[utoipa::path(post, path = "/api/v1/conversations/{id}/messages", tag = "conversations", params(("id" = String, Path)), request_body = SendMessageRequest,
    responses((status = 202, body = QueuedJobResponse), (status = 409, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn post_conversation_message() {}

#[utoipa::path(get, path = "/api/v1/jobs/{id}", tag = "conversations", params(("id" = String, Path)),
    responses((status = 200, body = JobStatusResponse), (status = 501, body = ProblemDetails)))]
fn get_job() {}

// --- Media ---
#[utoipa::path(post, path = "/api/v1/media/init", tag = "media", request_body = MediaInitRequest,
    responses((status = 201, body = MediaInitResponse), (status = 422, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn media_init() {}

#[utoipa::path(post, path = "/api/v1/media/{id}/complete", tag = "media", params(("id" = String, Path)), request_body = MediaCompleteRequest,
    responses((status = 200, body = MediaResponse), (status = 422, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn media_complete() {}

#[utoipa::path(get, path = "/api/v1/media/{id}", tag = "media", params(("id" = String, Path)),
    responses((status = 200, body = MediaResponse), (status = 501, body = ProblemDetails)))]
fn get_media() {}

// --- Plans, Revisions, Tasks ---
#[utoipa::path(get, path = "/api/v1/plans", tag = "plans",
    responses((status = 200, body = CursorPage<PlanResponse>), (status = 501, body = ProblemDetails)))]
fn list_plans() {}

#[utoipa::path(post, path = "/api/v1/plans", tag = "plans", request_body = CreatePlanRequest,
    responses((status = 201, body = PlanResponse), (status = 422, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn create_plan() {}

#[utoipa::path(get, path = "/api/v1/plans/{id}", tag = "plans", params(("id" = String, Path)),
    responses((status = 200, body = PlanResponse), (status = 501, body = ProblemDetails)))]
fn get_plan() {}

#[utoipa::path(post, path = "/api/v1/plans/{id}/tasks", tag = "plans", params(("id" = String, Path)), request_body = CreateTaskRequest,
    responses((status = 201, body = PlanTaskSummary), (status = 422, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn create_plan_task() {}

#[utoipa::path(post, path = "/api/v1/plans/{id}/revisions/{rev}/accept", tag = "plans", params(("id" = String, Path), ("rev" = u32, Path)), request_body = AcceptPlanRevisionRequest,
    responses((status = 200, body = PlanResponse), (status = 409, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn accept_plan_revision() {}

// --- Options & Quotes ---
#[utoipa::path(get, path = "/api/v1/tasks/{id}/options", tag = "quotes", params(("id" = String, Path)),
    responses((status = 200, body = CursorPage<QuoteResponse>), (status = 501, body = ProblemDetails)))]
fn get_task_options() {}

#[utoipa::path(post, path = "/api/v1/tasks/{id}/options", tag = "quotes", params(("id" = String, Path)), request_body = SearchOptionsRequest,
    responses((status = 200, body = CursorPage<QuoteResponse>), (status = 422, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn search_task_options() {}

#[utoipa::path(get, path = "/api/v1/quotes/{id}", tag = "quotes", params(("id" = String, Path)),
    responses((status = 200, body = QuoteResponse), (status = 501, body = ProblemDetails)))]
fn get_quote() {}

#[utoipa::path(post, path = "/api/v1/quotes/{id}/confirm", tag = "quotes", params(("id" = String, Path)), request_body = ConfirmQuoteRequest,
    responses((status = 201, body = BookingResponse), (status = 409, body = ProblemDetails), (status = 422, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn confirm_quote() {}

// --- Bookings (explicit transitions; no generic PATCH status) ---
#[utoipa::path(post, path = "/api/v1/bookings/{id}/accept", tag = "bookings", params(("id" = String, Path)), request_body = BookingActionRequest,
    responses((status = 200, body = BookingResponse), (status = 409, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn booking_accept() {}

#[utoipa::path(post, path = "/api/v1/bookings/{id}/decline", tag = "bookings", params(("id" = String, Path)), request_body = BookingActionRequest,
    responses((status = 200, body = BookingResponse), (status = 409, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn booking_decline() {}

#[utoipa::path(post, path = "/api/v1/bookings/{id}/reschedule", tag = "bookings", params(("id" = String, Path)), request_body = BookingActionRequest,
    responses((status = 200, body = BookingResponse), (status = 409, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn booking_reschedule() {}

#[utoipa::path(post, path = "/api/v1/bookings/{id}/cancel", tag = "bookings", params(("id" = String, Path)), request_body = BookingActionRequest,
    responses((status = 200, body = BookingResponse), (status = 409, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn booking_cancel() {}

#[utoipa::path(post, path = "/api/v1/bookings/{id}/arrive", tag = "bookings", params(("id" = String, Path)), request_body = BookingActionRequest,
    responses((status = 200, body = BookingResponse), (status = 409, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn booking_arrive() {}

#[utoipa::path(post, path = "/api/v1/bookings/{id}/complete", tag = "bookings", params(("id" = String, Path)), request_body = BookingActionRequest,
    responses((status = 200, body = BookingResponse), (status = 409, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn booking_complete() {}

#[utoipa::path(post, path = "/api/v1/bookings/{id}/acknowledge", tag = "bookings", params(("id" = String, Path)), request_body = BookingActionRequest,
    responses((status = 200, body = BookingResponse), (status = 409, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn booking_acknowledge() {}

#[utoipa::path(post, path = "/api/v1/bookings/{id}/dispute", tag = "bookings", params(("id" = String, Path)), request_body = BookingActionRequest,
    responses((status = 200, body = BookingResponse), (status = 409, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn booking_dispute() {}

// --- Providers & Batches ---
#[utoipa::path(get, path = "/api/v1/providers/crews", tag = "providers",
    responses((status = 200, body = CursorPage<CrewResponse>), (status = 501, body = ProblemDetails)))]
fn list_provider_crews() {}

#[utoipa::path(post, path = "/api/v1/providers/crews", tag = "providers", request_body = CreateCrewRequest,
    responses((status = 201, body = CrewResponse), (status = 422, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn create_provider_crew() {}

#[utoipa::path(get, path = "/api/v1/providers/machines", tag = "providers",
    responses((status = 200, body = CursorPage<MachineResponse>), (status = 501, body = ProblemDetails)))]
fn list_provider_machines() {}

#[utoipa::path(post, path = "/api/v1/providers/machines", tag = "providers", request_body = CreateMachineRequest,
    responses((status = 201, body = MachineResponse), (status = 422, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn create_provider_machine() {}

#[utoipa::path(get, path = "/api/v1/providers/availability", tag = "providers",
    responses((status = 200, body = CursorPage<AvailabilitySlotResponse>), (status = 501, body = ProblemDetails)))]
fn list_provider_availability() {}

#[utoipa::path(post, path = "/api/v1/providers/availability", tag = "providers", request_body = UpsertAvailabilityRequest,
    responses((status = 201, body = AvailabilitySlotResponse), (status = 409, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn create_provider_availability() {}

#[utoipa::path(get, path = "/api/v1/providers/maintenance", tag = "providers",
    responses((status = 200, body = CursorPage<MaintenanceResponse>), (status = 501, body = ProblemDetails)))]
fn list_provider_maintenance() {}

#[utoipa::path(post, path = "/api/v1/providers/maintenance", tag = "providers", request_body = CreateMaintenanceRequest,
    responses((status = 201, body = MaintenanceResponse), (status = 409, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn create_provider_maintenance() {}

#[utoipa::path(get, path = "/api/v1/providers/rate-cards", tag = "providers",
    responses((status = 200, body = CursorPage<RateCardResponse>), (status = 501, body = ProblemDetails)))]
fn list_provider_rate_cards() {}

#[utoipa::path(post, path = "/api/v1/providers/rate-cards", tag = "providers", request_body = CreateRateCardRequest,
    responses((status = 201, body = RateCardResponse), (status = 422, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn create_provider_rate_card() {}

#[utoipa::path(post, path = "/api/v1/batches", tag = "batches", request_body = CreateBatchRequest,
    responses((status = 201, body = BatchResponse), (status = 422, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn create_batch() {}

#[utoipa::path(get, path = "/api/v1/batches/{id}", tag = "batches", params(("id" = String, Path)),
    responses((status = 200, body = BatchResponse), (status = 501, body = ProblemDetails)))]
fn get_batch() {}

#[utoipa::path(post, path = "/api/v1/batches/{id}/members/{task}/propose", tag = "batches", params(("id" = String, Path), ("task" = String, Path)), request_body = ProposeBatchMemberRequest,
    responses((status = 200, body = BatchResponse), (status = 422, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn propose_batch_member() {}

// --- Soil & Seed ---
#[utoipa::path(post, path = "/api/v1/soil/reports", tag = "soil", request_body = CreateSoilReportRequest,
    responses((status = 201, body = SoilReportResponse), (status = 422, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn create_soil_report() {}

#[utoipa::path(get, path = "/api/v1/soil/{id}", tag = "soil", params(("id" = String, Path)),
    responses((status = 200, body = SoilReportResponse), (status = 501, body = ProblemDetails)))]
fn get_soil_report() {}

#[utoipa::path(post, path = "/api/v1/soil/{id}/correct", tag = "soil", params(("id" = String, Path)), request_body = SoilCorrectionRequest,
    responses((status = 200, body = SoilReportResponse), (status = 422, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn correct_soil_report() {}

#[utoipa::path(post, path = "/api/v1/soil/{id}/submit-review", tag = "soil", params(("id" = String, Path)),
    responses((status = 200, body = SoilReportResponse), (status = 422, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn submit_soil_review() {}

#[utoipa::path(post, path = "/api/v1/soil/{id}/decision", tag = "soil", params(("id" = String, Path)), request_body = SoilReviewDecisionRequest,
    responses((status = 200, body = SoilReportResponse), (status = 422, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn decide_soil_review() {}

#[utoipa::path(post, path = "/api/v1/seed/checks", tag = "seed", request_body = CreateSeedCheckRequest,
    responses((status = 201, body = SeedCheckResponse), (status = 422, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn create_seed_check() {}

#[utoipa::path(get, path = "/api/v1/seed/{id}", tag = "seed", params(("id" = String, Path)),
    responses((status = 200, body = SeedCheckResponse), (status = 501, body = ProblemDetails)))]
fn get_seed_check() {}

#[utoipa::path(post, path = "/api/v1/seed/{id}/recheck", tag = "seed", params(("id" = String, Path)),
    responses((status = 202, body = SeedCheckResponse), (status = 501, body = ProblemDetails)))]
fn recheck_seed() {}

#[utoipa::path(post, path = "/api/v1/seed/{id}/review", tag = "seed", params(("id" = String, Path)), request_body = SeedReviewRequest,
    responses((status = 200, body = SeedCheckResponse), (status = 422, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn review_seed() {}

// --- Warehouses, Receipts & Finance ---
#[utoipa::path(get, path = "/api/v1/warehouses/options", tag = "warehouse",
    responses((status = 200, body = CursorPage<WarehouseOptionDto>), (status = 501, body = ProblemDetails)))]
fn list_warehouse_options() {}

#[utoipa::path(post, path = "/api/v1/intakes", tag = "warehouse", request_body = CreateIntakeRequest,
    responses((status = 201, body = IntakeResponse), (status = 422, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn create_intake() {}

#[utoipa::path(post, path = "/api/v1/intakes/{id}/accept", tag = "warehouse", params(("id" = String, Path)), request_body = IntakeActionRequest,
    responses((status = 200, body = IntakeResponse), (status = 409, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn accept_intake() {}

#[utoipa::path(post, path = "/api/v1/intakes/{id}/assay", tag = "warehouse", params(("id" = String, Path)), request_body = IntakeActionRequest,
    responses((status = 200, body = IntakeResponse), (status = 409, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn assay_intake() {}

#[utoipa::path(post, path = "/api/v1/intakes/{id}/decision", tag = "warehouse", params(("id" = String, Path)), request_body = IntakeActionRequest,
    responses((status = 200, body = IntakeResponse), (status = 409, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn decide_intake() {}

#[utoipa::path(get, path = "/api/v1/receipts/{id}", tag = "warehouse", params(("id" = String, Path)),
    responses((status = 200, body = OfficialReceiptResponse), (status = 501, body = ProblemDetails)))]
fn get_receipt() {}

#[utoipa::path(get, path = "/api/v1/finance/offers", tag = "finance", params(("receipt_id" = String, Query)),
    responses((status = 200, body = CursorPage<LenderOfferResponse>), (status = 422, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn list_finance_offers() {}

#[utoipa::path(post, path = "/api/v1/referrals", tag = "finance", request_body = CreateReferralRequest,
    responses((status = 202, body = ReferralResponse), (status = 422, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn create_referral() {}

#[utoipa::path(get, path = "/api/v1/referrals/{id}", tag = "finance", params(("id" = String, Path)),
    responses((status = 200, body = ReferralResponse), (status = 501, body = ProblemDetails)))]
fn get_referral() {}

#[utoipa::path(post, path = "/api/v1/referrals/{id}/withdraw", tag = "finance", params(("id" = String, Path)), request_body = WithdrawReferralRequest,
    responses((status = 200, body = ReferralResponse), (status = 409, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn withdraw_referral() {}

// --- Payments, Support, Ops, Webhooks, Health ---
#[utoipa::path(post, path = "/api/v1/payments/checkout", tag = "payments", request_body = PaymentCheckoutRequest,
    responses((status = 201, body = PaymentResponse), (status = 422, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn payment_checkout() {}

#[utoipa::path(get, path = "/api/v1/payments/{id}", tag = "payments", params(("id" = String, Path)),
    responses((status = 200, body = PaymentResponse), (status = 501, body = ProblemDetails)))]
fn get_payment() {}

#[utoipa::path(post, path = "/api/v1/payments/{id}/refunds", tag = "payments", params(("id" = String, Path)), request_body = RefundRequest,
    responses((status = 202, body = PaymentResponse), (status = 422, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn refund_payment() {}

#[utoipa::path(post, path = "/api/v1/cash/ack", tag = "payments", request_body = CashAckRequest,
    responses((status = 200, body = PaymentResponse), (status = 422, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn cash_ack() {}

#[utoipa::path(post, path = "/api/v1/support/cases", tag = "support", request_body = CreateSupportCaseRequest,
    responses((status = 201, body = SupportCaseResponse), (status = 422, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn create_support_case() {}

#[utoipa::path(get, path = "/api/v1/support/cases/{id}", tag = "support", params(("id" = String, Path)),
    responses((status = 200, body = SupportCaseResponse), (status = 501, body = ProblemDetails)))]
fn get_support_case() {}

#[utoipa::path(post, path = "/api/v1/support/{id}/assign", tag = "support", params(("id" = String, Path)), request_body = SupportActionRequest,
    responses((status = 200, body = SupportCaseResponse), (status = 409, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn assign_support_case() {}

#[utoipa::path(post, path = "/api/v1/support/{id}/review", tag = "support", params(("id" = String, Path)), request_body = SupportActionRequest,
    responses((status = 200, body = SupportCaseResponse), (status = 409, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn review_support_case() {}

#[utoipa::path(post, path = "/api/v1/support/{id}/appeal", tag = "support", params(("id" = String, Path)), request_body = SupportActionRequest,
    responses((status = 200, body = SupportCaseResponse), (status = 409, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn appeal_support_case() {}

#[utoipa::path(get, path = "/api/v1/ops/queues", tag = "ops",
    responses((status = 200, body = CursorPage<SupportCaseResponse>), (status = 501, body = ProblemDetails)))]
fn get_ops_queues() {}

#[utoipa::path(get, path = "/api/v1/ops/audit", tag = "ops",
    responses((status = 200, body = CursorPage<serde_json::Value>), (status = 501, body = ProblemDetails)))]
fn get_ops_audit() {}

#[utoipa::path(post, path = "/api/v1/ops/source/decide", tag = "ops", request_body = OpsDecisionRequest,
    responses((status = 200, body = OpsDecisionResponse), (status = 422, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn ops_source_decide() {}

#[utoipa::path(post, path = "/api/v1/ops/provider/decide", tag = "ops", request_body = OpsDecisionRequest,
    responses((status = 200, body = OpsDecisionResponse), (status = 422, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn ops_provider_decide() {}

#[utoipa::path(post, path = "/api/v1/ops/feature-flags/decide", tag = "ops", request_body = OpsDecisionRequest,
    responses((status = 200, body = OpsDecisionResponse), (status = 422, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn ops_feature_flags_decide() {}

#[utoipa::path(post, path = "/api/v1/webhooks/{provider}", tag = "webhooks", params(("provider" = String, Path)),
    responses((status = 202, body = WebhookAckResponse), (status = 401, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn post_webhook() {}

#[utoipa::path(get, path = "/api/v1/health/live", tag = "health",
    responses((status = 200, body = HealthResponse)))]
fn health_live() {}

#[utoipa::path(get, path = "/api/v1/health/ready", tag = "health",
    responses((status = 200, body = HealthResponse), (status = 503, body = ProblemDetails)))]
fn health_ready() {}

#[utoipa::path(get, path = "/api/v1/metrics", tag = "health",
    responses((status = 200, body = String), (status = 403, body = ProblemDetails)))]
fn get_metrics() {}

// --- Internal AI & Scoped Read Tools ---
#[utoipa::path(post, path = "/internal/ai/interpret", tag = "internal-ai", request_body = InternalAiRequest,
    responses((status = 200, body = InternalAiResponse), (status = 422, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn internal_ai_interpret() {}

#[utoipa::path(post, path = "/internal/ai/extract", tag = "internal-ai", request_body = InternalAiRequest,
    responses((status = 200, body = InternalAiResponse), (status = 422, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn internal_ai_extract() {}

#[utoipa::path(post, path = "/internal/ai/compose", tag = "internal-ai", request_body = InternalAiRequest,
    responses((status = 200, body = InternalAiResponse), (status = 422, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn internal_ai_compose() {}

#[utoipa::path(post, path = "/internal/ai/stt", tag = "internal-ai", request_body = InternalAiRequest,
    responses((status = 200, body = InternalAiResponse), (status = 422, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn internal_ai_stt() {}

#[utoipa::path(post, path = "/internal/ai/tts", tag = "internal-ai", request_body = InternalAiRequest,
    responses((status = 200, body = InternalAiResponse), (status = 422, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn internal_ai_tts() {}

#[utoipa::path(post, path = "/internal/tools/{name}", tag = "internal-ai", params(("name" = String, Path)), request_body = InternalToolRequest,
    responses((status = 200, body = InternalToolResponse), (status = 403, body = ProblemDetails), (status = 501, body = ProblemDetails)))]
fn internal_tool_invoke() {}

#[derive(OpenApi)]
#[openapi(
    info(
        title = "KhetRaah v2.0 Authoritative API Contract",
        version = "2.0.0",
        description = "Contract-first HTTP API and canonical event/error schema for KhetRaah v2.0 (Rust Axum + PostgreSQL + Python AI + Next.js PWA)."
    ),
    paths(
        auth_otp_request,
        auth_otp_verify,
        auth_logout,
        get_me,
        patch_me,
        create_identity_link,
        verify_identity_link,
        delete_identity_link,
        list_consents,
        create_consent,
        withdraw_consent,
        create_privacy_request,
        list_farms,
        create_farm,
        list_plots,
        create_plot,
        patch_plot,
        list_seasons,
        create_season,
        post_conversation_message,
        get_job,
        media_init,
        media_complete,
        get_media,
        list_plans,
        create_plan,
        get_plan,
        create_plan_task,
        accept_plan_revision,
        get_task_options,
        search_task_options,
        get_quote,
        confirm_quote,
        booking_accept,
        booking_decline,
        booking_reschedule,
        booking_cancel,
        booking_arrive,
        booking_complete,
        booking_acknowledge,
        booking_dispute,
        list_provider_crews,
        create_provider_crew,
        list_provider_machines,
        create_provider_machine,
        list_provider_availability,
        create_provider_availability,
        list_provider_maintenance,
        create_provider_maintenance,
        list_provider_rate_cards,
        create_provider_rate_card,
        create_batch,
        get_batch,
        propose_batch_member,
        create_soil_report,
        get_soil_report,
        correct_soil_report,
        submit_soil_review,
        decide_soil_review,
        create_seed_check,
        get_seed_check,
        recheck_seed,
        review_seed,
        list_warehouse_options,
        create_intake,
        accept_intake,
        assay_intake,
        decide_intake,
        get_receipt,
        list_finance_offers,
        create_referral,
        get_referral,
        withdraw_referral,
        payment_checkout,
        get_payment,
        refund_payment,
        cash_ack,
        create_support_case,
        get_support_case,
        assign_support_case,
        review_support_case,
        appeal_support_case,
        get_ops_queues,
        get_ops_audit,
        ops_source_decide,
        ops_provider_decide,
        ops_feature_flags_decide,
        post_webhook,
        health_live,
        health_ready,
        get_metrics,
        internal_ai_interpret,
        internal_ai_extract,
        internal_ai_compose,
        internal_ai_stt,
        internal_ai_tts,
        internal_tool_invoke
    ),
    components(schemas(
        ProblemDetails,
        FieldError,
        EventEnvelope,
        EventPayload,
        EventType,
        AggregateType,
        ActorKind,
        ActorRef,
        GoldenScenarioFixture,
        Currency,
        Paise,
        NonNegativePaise,
        Quantity,
        Unit,
        PriceBasis,
        TimeWindow,
        RuntimeEnvironment,
        RiskOverlay,
        PlanStatus,
        PlanTaskState,
        PlanTaskEvent,
        BookingState,
        BookingEvent,
        MachineClaimState,
        LabourAllocationState,
        QuoteState,
        SoilReportState,
        SoilEvent,
        SeedCheckState,
        SeedEvent,
        StorageIntakeState,
        StorageIntakeEvent,
        OfficialReceiptState,
        ReceiptEvent,
        FinanceReferralState,
        FinanceEvent,
        PaymentState,
        PaymentEvent,
        SupportCaseState,
        SupportCaseEvent,
        MeasuredQuantityDto,
        TimeWindowDto,
        OtpRequest,
        OtpChallengeResponse,
        OtpVerifyRequest,
        SessionResponse,
        ProfileResponse,
        UpdateProfileRequest,
        IdentityLinkRequest,
        IdentityLinkVerifyRequest,
        IdentityLinkResponse,
        CreateConsentRequest,
        ConsentResponse,
        WithdrawConsentRequest,
        PrivacyRequestCreate,
        PrivacyRequestResponse,
        CreateFarmRequest,
        FarmResponse,
        CreatePlotRequest,
        UpdatePlotRequest,
        PlotResponse,
        CreateSeasonRequest,
        SeasonResponse,
        SendMessageRequest,
        QueuedJobResponse,
        JobStatusResponse,
        MediaInitRequest,
        MediaInitResponse,
        MediaCompleteRequest,
        MediaResponse,
        CreatePlanRequest,
        CreateTaskRequest,
        PlanCostSummary,
        PlanTaskSummary,
        ProposedRevisionSummary,
        PlanResponse,
        AcceptPlanRevisionRequest,
        SearchOptionsRequest,
        QuoteLineDto,
        AvailabilitySnapshotDto,
        QuoteResponse,
        ConfirmQuoteRequest,
        BookingResponse,
        BookingActionRequest,
        CreateCrewRequest,
        CrewResponse,
        CreateMachineRequest,
        MachineResponse,
        UpsertAvailabilityRequest,
        AvailabilitySlotResponse,
        CreateMaintenanceRequest,
        MaintenanceResponse,
        CreateRateCardRequest,
        RateCardResponse,
        CreateBatchRequest,
        BatchResponse,
        ProposeBatchMemberRequest,
        CreateSoilReportRequest,
        SoilReportResponse,
        SoilCorrectionRequest,
        SoilReviewDecisionRequest,
        CreateSeedCheckRequest,
        SeedCheckResponse,
        SeedReviewRequest,
        WarehouseOptionDto,
        CreateIntakeRequest,
        IntakeResponse,
        IntakeActionRequest,
        OfficialReceiptResponse,
        LenderOfferResponse,
        CreateReferralRequest,
        ReferralResponse,
        WithdrawReferralRequest,
        PaymentCheckoutRequest,
        PaymentResponse,
        RefundRequest,
        CashAckRequest,
        CreateSupportCaseRequest,
        SupportCaseResponse,
        SupportActionRequest,
        OpsDecisionRequest,
        OpsDecisionResponse,
        WebhookAckResponse,
        HealthResponse,
        InternalAiRequest,
        InternalAiResponse,
        InternalToolRequest,
        InternalToolResponse
    ))
)]
pub struct ApiDoc;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn openapi_spec_contains_all_required_paths_and_schemas() {
        let spec = ApiDoc::openapi();
        let json = serde_json::to_value(&spec).expect("serialize openapi");
        let paths = json["paths"].as_object().expect("paths object");
        assert!(
            paths.len() >= 65,
            "expected full /api/v1 and /internal inventory, got {}",
            paths.len()
        );
        assert!(paths.contains_key("/api/v1/quotes/{id}/confirm"));
        assert!(paths.contains_key("/api/v1/bookings/{id}/accept"));
        assert!(paths.contains_key("/api/v1/referrals"));
        assert!(paths.contains_key("/internal/ai/interpret"));
        assert!(paths.contains_key("/internal/tools/{name}"));
    }
}
