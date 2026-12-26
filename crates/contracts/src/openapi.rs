use utoipa::OpenApi;

use crate::ai::{Intent, Interpretation, ProposalOnlyTrue, ProposedEdge, Slot};
use crate::common::{
    ActorRef, CanonicalEventEnvelope, CursorPage, CursorPageQuery, DecimalString, FieldError,
    ProblemDetails, QuantityMeasurement, UuidV7,
};
use crate::domain::{
    AcceptPlanRevisionRequest, AddPlanTaskRequest, AsyncJobAcceptedResponse,
    AvailabilitySlotRequest, AvailabilitySnapshot, BatchResponse, BookingCommandRequest,
    BookingTransitionResponse, BoundingBox, CashAckRequest, ConfirmQuoteRequest,
    ConfirmQuoteResponse, ConsentEventResponse, ConsentGrantRequest, CreateBatchRequest,
    CreateFarmRequest, CreateIntakeRequest, CreatePlanRequest, CreatePlotRequest,
    CreateReferralRequest, CreateSeasonRequest, CreateSeedCheckRequest, CreateSoilReportRequest,
    CreateSupportCaseRequest, DecisionGate, ExtractedLabelField, FarmResponse,
    HealthStatusResponse, IdentityLinkRequest, IdentityLinkResponse, IdentityLinkVerifyRequest,
    IntakeOrderResponse, InternalAiRequest, InternalToolRequest, InternalToolResponse,
    LenderOfferResponse, MaintenanceBlockRequest, MediaCompleteRequest, MediaInitRequest,
    MediaInitResponse, MediaResponse, OfficialReceiptResponse, OpsAuditEntry, OpsDecisionRequest,
    OtpChallengeResponse, OtpRequest, OtpVerifyRequest, PaymentCheckoutRequest, PaymentResponse,
    PlanCostSummary, PlanResponse, PlanTaskSummary, PlotResponse, PostMessageRequest,
    PrivacyRightsRequest, PrivacyRightsResponse, ProfileResponse, ProposedRevisionRef,
    ProviderResourceRequest, ProviderResourceResponse, QuoteLine, QuoteScope, QuoteSnapshot,
    RateCardRequest, ReferralResponse, RefundRequest, SeasonResponse, SeedCheckResponse,
    SeedSourceAttempt, SessionResponse, SoilCorrectionRequest, SoilReportResponse,
    SoilReviewDecisionRequest, SupportActionRequest, SupportCaseResponse, TaskDependencyInput,
    TaskOptionsQuery, TimeWindow, UpdatePlotRequest, UpdateProfileRequest, WarehouseOptionResponse,
    WebhookAckResponse,
};
use crate::enums::{
    ActorKind, AvailabilityStatus, BookingState, CropSeason, Currency, DecisionGateScope,
    DependencyKind, DependencySource, FinanceReferralState, IntentAction, JobState,
    LabourAllocationState, LocationPrecision, MachineClaimState, PaymentState,
    PhysicalAuthenticity, PlanStatus, PlanTaskState, PriceType, QuantityUnit, QuoteLineKind,
    QuoteState, ReceiptStatus, RiskOverlay, SeedLookupState, SkillDomain, SlotProvenance,
    SoilReportState, StorageIntakeState, SupportCaseState,
};

// ---------------------------------------------------------------------------
// Group 1: Auth
// ---------------------------------------------------------------------------
#[utoipa::path(post, path = "/api/v1/auth/otp/request", tag = "01_auth", request_body = OtpRequest, responses((status = 200, body = OtpChallengeResponse), (status = 422, body = ProblemDetails), (status = 429, body = ProblemDetails)))]
#[allow(dead_code)]
fn auth_otp_request() {}

#[utoipa::path(post, path = "/api/v1/auth/otp/verify", tag = "01_auth", request_body = OtpVerifyRequest, responses((status = 200, body = SessionResponse), (status = 401, body = ProblemDetails)))]
#[allow(dead_code)]
fn auth_otp_verify() {}

#[utoipa::path(post, path = "/api/v1/auth/logout", tag = "01_auth", responses((status = 204), (status = 401, body = ProblemDetails)))]
#[allow(dead_code)]
fn auth_logout() {}

// ---------------------------------------------------------------------------
// Group 2: Profile & Identity Links
// ---------------------------------------------------------------------------
#[utoipa::path(get, path = "/api/v1/me", tag = "02_profile_identity", responses((status = 200, body = ProfileResponse), (status = 401, body = ProblemDetails)))]
#[allow(dead_code)]
fn get_me() {}

#[utoipa::path(patch, path = "/api/v1/me", tag = "02_profile_identity", request_body = UpdateProfileRequest, responses((status = 200, body = ProfileResponse), (status = 422, body = ProblemDetails)))]
#[allow(dead_code)]
fn patch_me() {}

#[utoipa::path(post, path = "/api/v1/identity-links", tag = "02_profile_identity", request_body = IdentityLinkRequest, responses((status = 201, body = IdentityLinkResponse), (status = 409, body = ProblemDetails)))]
#[allow(dead_code)]
fn create_identity_link() {}

#[utoipa::path(post, path = "/api/v1/identity-links/{id}/verify", tag = "02_profile_identity", params(("id" = String, Path, description = "Identity link ID")), request_body = IdentityLinkVerifyRequest, responses((status = 200, body = IdentityLinkResponse), (status = 422, body = ProblemDetails)))]
#[allow(dead_code)]
fn verify_identity_link() {}

#[utoipa::path(delete, path = "/api/v1/identity-links/{id}", tag = "02_profile_identity", params(("id" = String, Path, description = "Identity link ID")), responses((status = 204), (status = 404, body = ProblemDetails)))]
#[allow(dead_code)]
fn delete_identity_link() {}

// ---------------------------------------------------------------------------
// Group 3: Consents & Privacy Rights
// ---------------------------------------------------------------------------
#[utoipa::path(get, path = "/api/v1/consents", tag = "03_consents_privacy", params(("cursor" = Option<String>, Query), ("limit" = Option<u8>, Query)), responses((status = 200, body = CursorPage<ConsentEventResponse>)))]
#[allow(dead_code)]
fn list_consents() {}

#[utoipa::path(post, path = "/api/v1/consents", tag = "03_consents_privacy", request_body = ConsentGrantRequest, responses((status = 201, body = ConsentEventResponse), (status = 422, body = ProblemDetails)))]
#[allow(dead_code)]
fn grant_consent() {}

#[utoipa::path(post, path = "/api/v1/consents/{id}/withdraw", tag = "03_consents_privacy", params(("id" = String, Path, description = "Consent event ID")), responses((status = 200, body = ConsentEventResponse), (status = 404, body = ProblemDetails)))]
#[allow(dead_code)]
fn withdraw_consent() {}

#[utoipa::path(post, path = "/api/v1/privacy/requests", tag = "03_consents_privacy", request_body = PrivacyRightsRequest, responses((status = 202, body = PrivacyRightsResponse), (status = 422, body = ProblemDetails)))]
#[allow(dead_code)]
fn create_privacy_request() {}

// ---------------------------------------------------------------------------
// Group 4: Farms, Plots & Seasons
// ---------------------------------------------------------------------------
#[utoipa::path(get, path = "/api/v1/farms", tag = "04_farms_plots_seasons", params(("cursor" = Option<String>, Query), ("limit" = Option<u8>, Query)), responses((status = 200, body = CursorPage<FarmResponse>)))]
#[allow(dead_code)]
fn list_farms() {}

#[utoipa::path(post, path = "/api/v1/farms", tag = "04_farms_plots_seasons", request_body = CreateFarmRequest, responses((status = 201, body = FarmResponse), (status = 422, body = ProblemDetails)))]
#[allow(dead_code)]
fn create_farm() {}

#[utoipa::path(get, path = "/api/v1/plots", tag = "04_farms_plots_seasons", params(("cursor" = Option<String>, Query), ("limit" = Option<u8>, Query)), responses((status = 200, body = CursorPage<PlotResponse>)))]
#[allow(dead_code)]
fn list_plots() {}

#[utoipa::path(post, path = "/api/v1/plots", tag = "04_farms_plots_seasons", request_body = CreatePlotRequest, responses((status = 201, body = PlotResponse), (status = 422, body = ProblemDetails)))]
#[allow(dead_code)]
fn create_plot() {}

#[utoipa::path(patch, path = "/api/v1/plots/{id}", tag = "04_farms_plots_seasons", params(("id" = String, Path)), request_body = UpdatePlotRequest, responses((status = 200, body = PlotResponse), (status = 409, body = ProblemDetails)))]
#[allow(dead_code)]
fn patch_plot() {}

#[utoipa::path(get, path = "/api/v1/seasons", tag = "04_farms_plots_seasons", params(("cursor" = Option<String>, Query), ("limit" = Option<u8>, Query)), responses((status = 200, body = CursorPage<SeasonResponse>)))]
#[allow(dead_code)]
fn list_seasons() {}

#[utoipa::path(post, path = "/api/v1/seasons", tag = "04_farms_plots_seasons", request_body = CreateSeasonRequest, responses((status = 201, body = SeasonResponse), (status = 422, body = ProblemDetails)))]
#[allow(dead_code)]
fn create_season() {}

// ---------------------------------------------------------------------------
// Group 5: Conversations & Jobs
// ---------------------------------------------------------------------------
#[utoipa::path(post, path = "/api/v1/conversations/{id}/messages", tag = "05_conversations_jobs", params(("id" = String, Path)), request_body = PostMessageRequest, responses((status = 202, body = AsyncJobAcceptedResponse), (status = 409, body = ProblemDetails)))]
#[allow(dead_code)]
fn post_conversation_message() {}

#[utoipa::path(get, path = "/api/v1/jobs/{id}", tag = "05_conversations_jobs", params(("id" = String, Path)), responses((status = 200, body = AsyncJobAcceptedResponse), (status = 404, body = ProblemDetails)))]
#[allow(dead_code)]
fn get_job_status() {}

// ---------------------------------------------------------------------------
// Group 6: Media Quarantine & Access
// ---------------------------------------------------------------------------
#[utoipa::path(post, path = "/api/v1/media/init", tag = "06_media", request_body = MediaInitRequest, responses((status = 201, body = MediaInitResponse), (status = 422, body = ProblemDetails)))]
#[allow(dead_code)]
fn init_media_upload() {}

#[utoipa::path(post, path = "/api/v1/media/{id}/complete", tag = "06_media", params(("id" = String, Path)), request_body = MediaCompleteRequest, responses((status = 200, body = MediaResponse), (status = 422, body = ProblemDetails)))]
#[allow(dead_code)]
fn complete_media_upload() {}

#[utoipa::path(get, path = "/api/v1/media/{id}", tag = "06_media", params(("id" = String, Path)), responses((status = 200, body = MediaResponse), (status = 403, body = ProblemDetails)))]
#[allow(dead_code)]
fn get_media() {}

// ---------------------------------------------------------------------------
// Group 7: Work Plans & Revisions (no generic PATCH status)
// ---------------------------------------------------------------------------
#[utoipa::path(get, path = "/api/v1/plans", tag = "07_plans", params(("cursor" = Option<String>, Query), ("limit" = Option<u8>, Query)), responses((status = 200, body = CursorPage<PlanResponse>)))]
#[allow(dead_code)]
fn list_plans() {}

#[utoipa::path(post, path = "/api/v1/plans", tag = "07_plans", request_body = CreatePlanRequest, responses((status = 201, body = PlanResponse), (status = 422, body = ProblemDetails)))]
#[allow(dead_code)]
fn create_plan() {}

#[utoipa::path(get, path = "/api/v1/plans/{id}", tag = "07_plans", params(("id" = String, Path)), responses((status = 200, body = PlanResponse), (status = 404, body = ProblemDetails)))]
#[allow(dead_code)]
fn get_plan() {}

#[utoipa::path(post, path = "/api/v1/plans/{id}/tasks", tag = "07_plans", params(("id" = String, Path)), request_body = AddPlanTaskRequest, responses((status = 201, body = PlanResponse), (status = 422, body = ProblemDetails)))]
#[allow(dead_code)]
fn add_plan_task() {}

#[utoipa::path(post, path = "/api/v1/plans/{id}/revisions/{rev}/accept", tag = "07_plans", params(("id" = String, Path), ("rev" = u32, Path)), request_body = AcceptPlanRevisionRequest, responses((status = 200, body = PlanResponse), (status = 409, body = ProblemDetails)))]
#[allow(dead_code)]
fn accept_plan_revision() {}

// ---------------------------------------------------------------------------
// Group 8: Task Options & Quotes
// ---------------------------------------------------------------------------
#[utoipa::path(get, path = "/api/v1/tasks/{id}/options", tag = "08_task_options_quotes", params(("id" = String, Path), ("cursor" = Option<String>, Query), ("limit" = Option<u8>, Query)), responses((status = 200, body = CursorPage<QuoteSnapshot>)))]
#[allow(dead_code)]
fn get_task_options() {}

#[utoipa::path(post, path = "/api/v1/tasks/{id}/options", tag = "08_task_options_quotes", params(("id" = String, Path)), request_body = TaskOptionsQuery, responses((status = 200, body = CursorPage<QuoteSnapshot>)))]
#[allow(dead_code)]
fn search_task_options() {}

#[utoipa::path(get, path = "/api/v1/quotes/{id}", tag = "08_task_options_quotes", params(("id" = String, Path)), responses((status = 200, body = QuoteSnapshot), (status = 404, body = ProblemDetails)))]
#[allow(dead_code)]
fn get_quote() {}

// ---------------------------------------------------------------------------
// Group 9: Quote Confirm
// ---------------------------------------------------------------------------
#[utoipa::path(post, path = "/api/v1/quotes/{id}/confirm", tag = "09_quote_confirm", params(("id" = String, Path)), request_body = ConfirmQuoteRequest, responses((status = 201, body = ConfirmQuoteResponse), (status = 409, body = ProblemDetails), (status = 422, body = ProblemDetails)))]
#[allow(dead_code)]
fn confirm_quote() {}

// ---------------------------------------------------------------------------
// Group 10: Booking State Transitions (explicit commands only, NO PATCH)
// ---------------------------------------------------------------------------
#[utoipa::path(post, path = "/api/v1/bookings/{id}/accept", tag = "10_bookings", params(("id" = String, Path)), request_body = BookingCommandRequest, responses((status = 200, body = BookingTransitionResponse), (status = 409, body = ProblemDetails)))]
#[allow(dead_code)]
fn booking_accept() {}

#[utoipa::path(post, path = "/api/v1/bookings/{id}/decline", tag = "10_bookings", params(("id" = String, Path)), request_body = BookingCommandRequest, responses((status = 200, body = BookingTransitionResponse), (status = 409, body = ProblemDetails)))]
#[allow(dead_code)]
fn booking_decline() {}

#[utoipa::path(post, path = "/api/v1/bookings/{id}/reschedule", tag = "10_bookings", params(("id" = String, Path)), request_body = BookingCommandRequest, responses((status = 200, body = BookingTransitionResponse), (status = 409, body = ProblemDetails)))]
#[allow(dead_code)]
fn booking_reschedule() {}

#[utoipa::path(post, path = "/api/v1/bookings/{id}/cancel", tag = "10_bookings", params(("id" = String, Path)), request_body = BookingCommandRequest, responses((status = 200, body = BookingTransitionResponse), (status = 409, body = ProblemDetails)))]
#[allow(dead_code)]
fn booking_cancel() {}

#[utoipa::path(post, path = "/api/v1/bookings/{id}/arrive", tag = "10_bookings", params(("id" = String, Path)), request_body = BookingCommandRequest, responses((status = 200, body = BookingTransitionResponse), (status = 409, body = ProblemDetails)))]
#[allow(dead_code)]
fn booking_arrive() {}

#[utoipa::path(post, path = "/api/v1/bookings/{id}/complete", tag = "10_bookings", params(("id" = String, Path)), request_body = BookingCommandRequest, responses((status = 200, body = BookingTransitionResponse), (status = 409, body = ProblemDetails)))]
#[allow(dead_code)]
fn booking_complete() {}

#[utoipa::path(post, path = "/api/v1/bookings/{id}/acknowledge", tag = "10_bookings", params(("id" = String, Path)), request_body = BookingCommandRequest, responses((status = 200, body = BookingTransitionResponse), (status = 409, body = ProblemDetails)))]
#[allow(dead_code)]
fn booking_acknowledge() {}

#[utoipa::path(post, path = "/api/v1/bookings/{id}/dispute", tag = "10_bookings", params(("id" = String, Path)), request_body = BookingCommandRequest, responses((status = 200, body = BookingTransitionResponse), (status = 409, body = ProblemDetails)))]
#[allow(dead_code)]
fn booking_dispute() {}

// ---------------------------------------------------------------------------
// Group 11: Provider Resources
// ---------------------------------------------------------------------------
#[utoipa::path(get, path = "/api/v1/providers/crews", tag = "11_providers", params(("cursor" = Option<String>, Query), ("limit" = Option<u8>, Query)), responses((status = 200, body = CursorPage<ProviderResourceResponse>)))]
#[allow(dead_code)]
fn list_provider_crews() {}

#[utoipa::path(post, path = "/api/v1/providers/crews", tag = "11_providers", request_body = ProviderResourceRequest, responses((status = 201, body = ProviderResourceResponse)))]
#[allow(dead_code)]
fn create_provider_crew() {}

#[utoipa::path(get, path = "/api/v1/providers/machines", tag = "11_providers", params(("cursor" = Option<String>, Query), ("limit" = Option<u8>, Query)), responses((status = 200, body = CursorPage<ProviderResourceResponse>)))]
#[allow(dead_code)]
fn list_provider_machines() {}

#[utoipa::path(post, path = "/api/v1/providers/machines", tag = "11_providers", request_body = ProviderResourceRequest, responses((status = 201, body = ProviderResourceResponse)))]
#[allow(dead_code)]
fn create_provider_machine() {}

#[utoipa::path(post, path = "/api/v1/providers/availability", tag = "11_providers", request_body = AvailabilitySlotRequest, responses((status = 201, body = ProviderResourceResponse), (status = 409, body = ProblemDetails)))]
#[allow(dead_code)]
fn create_provider_availability() {}

#[utoipa::path(post, path = "/api/v1/providers/maintenance", tag = "11_providers", request_body = MaintenanceBlockRequest, responses((status = 201, body = ProviderResourceResponse), (status = 409, body = ProblemDetails)))]
#[allow(dead_code)]
fn create_provider_maintenance() {}

#[utoipa::path(post, path = "/api/v1/providers/rate-cards", tag = "11_providers", request_body = RateCardRequest, responses((status = 201, body = ProviderResourceResponse)))]
#[allow(dead_code)]
fn create_provider_rate_card() {}

// ---------------------------------------------------------------------------
// Group 12: Route Batches
// ---------------------------------------------------------------------------
#[utoipa::path(post, path = "/api/v1/batches", tag = "12_batches", request_body = CreateBatchRequest, responses((status = 201, body = BatchResponse), (status = 422, body = ProblemDetails)))]
#[allow(dead_code)]
fn create_batch() {}

#[utoipa::path(get, path = "/api/v1/batches/{id}", tag = "12_batches", params(("id" = String, Path)), responses((status = 200, body = BatchResponse), (status = 404, body = ProblemDetails)))]
#[allow(dead_code)]
fn get_batch() {}

#[utoipa::path(post, path = "/api/v1/batches/{id}/members/{task}/propose", tag = "12_batches", params(("id" = String, Path), ("task" = String, Path)), responses((status = 200, body = QuoteSnapshot), (status = 422, body = ProblemDetails)))]
#[allow(dead_code)]
fn propose_batch_member() {}

// ---------------------------------------------------------------------------
// Group 13: Soil Reports & Review
// ---------------------------------------------------------------------------
#[utoipa::path(post, path = "/api/v1/soil/reports", tag = "13_soil", request_body = CreateSoilReportRequest, responses((status = 202, body = SoilReportResponse), (status = 422, body = ProblemDetails)))]
#[allow(dead_code)]
fn create_soil_report() {}

#[utoipa::path(get, path = "/api/v1/soil/{id}", tag = "13_soil", params(("id" = String, Path)), responses((status = 200, body = SoilReportResponse), (status = 404, body = ProblemDetails)))]
#[allow(dead_code)]
fn get_soil_report() {}

#[utoipa::path(post, path = "/api/v1/soil/{id}/correct", tag = "13_soil", params(("id" = String, Path)), request_body = SoilCorrectionRequest, responses((status = 200, body = SoilReportResponse)))]
#[allow(dead_code)]
fn correct_soil_report() {}

#[utoipa::path(post, path = "/api/v1/soil/{id}/submit-review", tag = "13_soil", params(("id" = String, Path)), responses((status = 200, body = SoilReportResponse)))]
#[allow(dead_code)]
fn submit_soil_review() {}

#[utoipa::path(post, path = "/api/v1/soil/{id}/decision", tag = "13_soil", params(("id" = String, Path)), request_body = SoilReviewDecisionRequest, responses((status = 200, body = SoilReportResponse), (status = 403, body = ProblemDetails)))]
#[allow(dead_code)]
fn decide_soil_review() {}

// ---------------------------------------------------------------------------
// Group 14: Seed Checks
// ---------------------------------------------------------------------------
#[utoipa::path(post, path = "/api/v1/seed/checks", tag = "14_seed", request_body = CreateSeedCheckRequest, responses((status = 201, body = SeedCheckResponse), (status = 503, body = ProblemDetails)))]
#[allow(dead_code)]
fn create_seed_check() {}

#[utoipa::path(get, path = "/api/v1/seed/{id}", tag = "14_seed", params(("id" = String, Path)), responses((status = 200, body = SeedCheckResponse), (status = 404, body = ProblemDetails)))]
#[allow(dead_code)]
fn get_seed_check() {}

#[utoipa::path(post, path = "/api/v1/seed/{id}/recheck", tag = "14_seed", params(("id" = String, Path)), responses((status = 202, body = SeedCheckResponse)))]
#[allow(dead_code)]
fn recheck_seed() {}

#[utoipa::path(post, path = "/api/v1/seed/{id}/review", tag = "14_seed", params(("id" = String, Path)), responses((status = 200, body = SeedCheckResponse)))]
#[allow(dead_code)]
fn review_seed() {}

// ---------------------------------------------------------------------------
// Group 15: Warehouses, Intakes & Receipts
// ---------------------------------------------------------------------------
#[utoipa::path(get, path = "/api/v1/warehouses/options", tag = "15_warehouses_receipts", params(("cursor" = Option<String>, Query), ("limit" = Option<u8>, Query)), responses((status = 200, body = CursorPage<WarehouseOptionResponse>)))]
#[allow(dead_code)]
fn list_warehouse_options() {}

#[utoipa::path(post, path = "/api/v1/intakes", tag = "15_warehouses_receipts", request_body = CreateIntakeRequest, responses((status = 201, body = IntakeOrderResponse), (status = 422, body = ProblemDetails)))]
#[allow(dead_code)]
fn create_intake() {}

#[utoipa::path(post, path = "/api/v1/intakes/{id}/accept", tag = "15_warehouses_receipts", params(("id" = String, Path)), responses((status = 200, body = IntakeOrderResponse)))]
#[allow(dead_code)]
fn accept_intake() {}

#[utoipa::path(post, path = "/api/v1/intakes/{id}/assay", tag = "15_warehouses_receipts", params(("id" = String, Path)), responses((status = 200, body = IntakeOrderResponse)))]
#[allow(dead_code)]
fn assay_intake() {}

#[utoipa::path(post, path = "/api/v1/intakes/{id}/decision", tag = "15_warehouses_receipts", params(("id" = String, Path)), responses((status = 200, body = IntakeOrderResponse)))]
#[allow(dead_code)]
fn decide_intake() {}

#[utoipa::path(get, path = "/api/v1/receipts/{id}", tag = "15_warehouses_receipts", params(("id" = String, Path)), responses((status = 200, body = OfficialReceiptResponse), (status = 404, body = ProblemDetails)))]
#[allow(dead_code)]
fn get_receipt() {}

// ---------------------------------------------------------------------------
// Group 16: Finance Offers & Referrals
// ---------------------------------------------------------------------------
#[utoipa::path(get, path = "/api/v1/finance/offers", tag = "16_finance", params(("receipt_id" = String, Query), ("cursor" = Option<String>, Query), ("limit" = Option<u8>, Query)), responses((status = 200, body = CursorPage<LenderOfferResponse>), (status = 422, body = ProblemDetails)))]
#[allow(dead_code)]
fn list_finance_offers() {}

#[utoipa::path(post, path = "/api/v1/referrals", tag = "16_finance", request_body = CreateReferralRequest, responses((status = 202, body = ReferralResponse), (status = 422, body = ProblemDetails), (status = 503, body = ProblemDetails)))]
#[allow(dead_code)]
fn create_referral() {}

#[utoipa::path(get, path = "/api/v1/referrals/{id}", tag = "16_finance", params(("id" = String, Path)), responses((status = 200, body = ReferralResponse), (status = 404, body = ProblemDetails)))]
#[allow(dead_code)]
fn get_referral() {}

#[utoipa::path(post, path = "/api/v1/referrals/{id}/withdraw", tag = "16_finance", params(("id" = String, Path)), responses((status = 200, body = ReferralResponse)))]
#[allow(dead_code)]
fn withdraw_referral() {}

// ---------------------------------------------------------------------------
// Group 17: Payments & Cash Ack
// ---------------------------------------------------------------------------
#[utoipa::path(post, path = "/api/v1/payments/checkout", tag = "17_payments", request_body = PaymentCheckoutRequest, responses((status = 201, body = PaymentResponse), (status = 409, body = ProblemDetails)))]
#[allow(dead_code)]
fn create_payment_checkout() {}

#[utoipa::path(get, path = "/api/v1/payments/{id}", tag = "17_payments", params(("id" = String, Path)), responses((status = 200, body = PaymentResponse), (status = 404, body = ProblemDetails)))]
#[allow(dead_code)]
fn get_payment() {}

#[utoipa::path(post, path = "/api/v1/payments/{id}/refunds", tag = "17_payments", params(("id" = String, Path)), request_body = RefundRequest, responses((status = 202, body = PaymentResponse)))]
#[allow(dead_code)]
fn create_payment_refund() {}

#[utoipa::path(post, path = "/api/v1/cash/ack", tag = "17_payments", request_body = CashAckRequest, responses((status = 200, body = PaymentResponse)))]
#[allow(dead_code)]
fn acknowledge_cash_payment() {}

// ---------------------------------------------------------------------------
// Group 18: Support Cases
// ---------------------------------------------------------------------------
#[utoipa::path(post, path = "/api/v1/support/cases", tag = "18_support", request_body = CreateSupportCaseRequest, responses((status = 201, body = SupportCaseResponse)))]
#[allow(dead_code)]
fn create_support_case() {}

#[utoipa::path(get, path = "/api/v1/support/cases/{id}", tag = "18_support", params(("id" = String, Path)), responses((status = 200, body = SupportCaseResponse), (status = 404, body = ProblemDetails)))]
#[allow(dead_code)]
fn get_support_case() {}

#[utoipa::path(post, path = "/api/v1/support/{id}/assign", tag = "18_support", params(("id" = String, Path)), request_body = SupportActionRequest, responses((status = 200, body = SupportCaseResponse)))]
#[allow(dead_code)]
fn assign_support_case() {}

#[utoipa::path(post, path = "/api/v1/support/{id}/review", tag = "18_support", params(("id" = String, Path)), request_body = SupportActionRequest, responses((status = 200, body = SupportCaseResponse)))]
#[allow(dead_code)]
fn review_support_case() {}

#[utoipa::path(post, path = "/api/v1/support/{id}/appeal", tag = "18_support", params(("id" = String, Path)), request_body = SupportActionRequest, responses((status = 200, body = SupportCaseResponse)))]
#[allow(dead_code)]
fn appeal_support_case() {}

// ---------------------------------------------------------------------------
// Group 19: Ops Queues, Audit & Governance
// ---------------------------------------------------------------------------
#[utoipa::path(get, path = "/api/v1/ops/queues", tag = "19_ops", params(("cursor" = Option<String>, Query), ("limit" = Option<u8>, Query)), responses((status = 200, body = CursorPage<SupportCaseResponse>)))]
#[allow(dead_code)]
fn list_ops_queues() {}

#[utoipa::path(get, path = "/api/v1/ops/audit", tag = "19_ops", params(("cursor" = Option<String>, Query), ("limit" = Option<u8>, Query)), responses((status = 200, body = CursorPage<OpsAuditEntry>)))]
#[allow(dead_code)]
fn list_ops_audit() {}

#[utoipa::path(post, path = "/api/v1/ops/source/decide", tag = "19_ops", request_body = OpsDecisionRequest, responses((status = 200, body = OpsAuditEntry)))]
#[allow(dead_code)]
fn ops_decide_source() {}

#[utoipa::path(post, path = "/api/v1/ops/provider/decide", tag = "19_ops", request_body = OpsDecisionRequest, responses((status = 200, body = OpsAuditEntry)))]
#[allow(dead_code)]
fn ops_decide_provider() {}

#[utoipa::path(post, path = "/api/v1/ops/feature-flags/decide", tag = "19_ops", request_body = OpsDecisionRequest, responses((status = 200, body = OpsAuditEntry)))]
#[allow(dead_code)]
fn ops_decide_feature_flags() {}

// ---------------------------------------------------------------------------
// Group 20: Webhooks
// ---------------------------------------------------------------------------
#[utoipa::path(post, path = "/api/v1/webhooks/{provider}", tag = "20_webhooks", params(("provider" = String, Path)), responses((status = 202, body = WebhookAckResponse), (status = 401, body = ProblemDetails), (status = 409, body = ProblemDetails)))]
#[allow(dead_code)]
fn receive_provider_webhook() {}

// ---------------------------------------------------------------------------
// Group 21: Health & Metrics
// ---------------------------------------------------------------------------
#[utoipa::path(get, path = "/api/v1/health/live", tag = "21_health_metrics", responses((status = 200, body = HealthStatusResponse)))]
#[allow(dead_code)]
fn health_live() {}

#[utoipa::path(get, path = "/api/v1/health/ready", tag = "21_health_metrics", responses((status = 200, body = HealthStatusResponse), (status = 503, body = ProblemDetails)))]
#[allow(dead_code)]
fn health_ready() {}

#[utoipa::path(get, path = "/api/v1/metrics", tag = "21_health_metrics", responses((status = 200, content_type = "text/plain", body = String)))]
#[allow(dead_code)]
fn prometheus_metrics() {}

// ---------------------------------------------------------------------------
// Group 22: Internal AI & Read-Only Tools
// ---------------------------------------------------------------------------
#[utoipa::path(post, path = "/api/v1/internal/ai/interpret", tag = "22_internal_ai", request_body = InternalAiRequest, responses((status = 200, body = Interpretation), (status = 422, body = ProblemDetails)))]
#[allow(dead_code)]
fn internal_ai_interpret() {}

#[utoipa::path(post, path = "/api/v1/internal/ai/extract", tag = "22_internal_ai", request_body = InternalAiRequest, responses((status = 200, body = Interpretation)))]
#[allow(dead_code)]
fn internal_ai_extract() {}

#[utoipa::path(post, path = "/api/v1/internal/ai/compose", tag = "22_internal_ai", request_body = InternalAiRequest, responses((status = 200, body = Interpretation)))]
#[allow(dead_code)]
fn internal_ai_compose() {}

#[utoipa::path(post, path = "/api/v1/internal/ai/stt", tag = "22_internal_ai", request_body = InternalAiRequest, responses((status = 200, body = Interpretation)))]
#[allow(dead_code)]
fn internal_ai_stt() {}

#[utoipa::path(post, path = "/api/v1/internal/ai/tts", tag = "22_internal_ai", request_body = InternalAiRequest, responses((status = 200, body = Interpretation)))]
#[allow(dead_code)]
fn internal_ai_tts() {}

#[utoipa::path(post, path = "/api/v1/internal/tools/{name}", tag = "22_internal_ai", params(("name" = String, Path)), request_body = InternalToolRequest, responses((status = 200, body = InternalToolResponse), (status = 403, body = ProblemDetails)))]
#[allow(dead_code)]
fn internal_read_tool() {}

/// Unified OpenAPI 3.1.0 specification covering all 22 endpoint groups from Buildbook Section 4.
#[derive(OpenApi)]
#[openapi(
    info(
        title = "KhetRaah Canonical API",
        version = "2.0.0",
        description = "Executable OpenAPI 3.1.0 contract generated from crates/contracts covering all 22 endpoint groups in KhetRaah Engineering Buildbook v2.0 Section 4."
    ),
    paths(
        // 01 Auth
        auth_otp_request, auth_otp_verify, auth_logout,
        // 02 Profile & Identity Links
        get_me, patch_me, create_identity_link, verify_identity_link, delete_identity_link,
        // 03 Consents & Privacy
        list_consents, grant_consent, withdraw_consent, create_privacy_request,
        // 04 Farms, Plots, Seasons
        list_farms, create_farm, list_plots, create_plot, patch_plot, list_seasons, create_season,
        // 05 Conversations & Jobs
        post_conversation_message, get_job_status,
        // 06 Media
        init_media_upload, complete_media_upload, get_media,
        // 07 Plans & Revisions
        list_plans, create_plan, get_plan, add_plan_task, accept_plan_revision,
        // 08 Task Options & Quotes
        get_task_options, search_task_options, get_quote,
        // 09 Quote Confirm
        confirm_quote,
        // 10 Booking Transitions
        booking_accept, booking_decline, booking_reschedule, booking_cancel,
        booking_arrive, booking_complete, booking_acknowledge, booking_dispute,
        // 11 Providers
        list_provider_crews, create_provider_crew, list_provider_machines, create_provider_machine,
        create_provider_availability, create_provider_maintenance, create_provider_rate_card,
        // 12 Batches
        create_batch, get_batch, propose_batch_member,
        // 13 Soil
        create_soil_report, get_soil_report, correct_soil_report, submit_soil_review, decide_soil_review,
        // 14 Seed
        create_seed_check, get_seed_check, recheck_seed, review_seed,
        // 15 Warehouses & Receipts
        list_warehouse_options, create_intake, accept_intake, assay_intake, decide_intake, get_receipt,
        // 16 Finance
        list_finance_offers, create_referral, get_referral, withdraw_referral,
        // 17 Payments
        create_payment_checkout, get_payment, create_payment_refund, acknowledge_cash_payment,
        // 18 Support
        create_support_case, get_support_case, assign_support_case, review_support_case, appeal_support_case,
        // 19 Ops
        list_ops_queues, list_ops_audit, ops_decide_source, ops_decide_provider, ops_decide_feature_flags,
        // 20 Webhooks
        receive_provider_webhook,
        // 21 Health & Metrics
        health_live, health_ready, prometheus_metrics,
        // 22 Internal AI
        internal_ai_interpret, internal_ai_extract, internal_ai_compose,
        internal_ai_stt, internal_ai_tts, internal_read_tool,
    ),
    components(schemas(
        // Enums
        BookingState, SeedLookupState, SoilReportState, RiskOverlay, QuoteLineKind,
        PlanStatus, PlanTaskState, DependencyKind, DependencySource, DecisionGateScope,
        MachineClaimState, LabourAllocationState, StorageIntakeState, ReceiptStatus,
        FinanceReferralState, PaymentState, SupportCaseState, QuoteState, PriceType,
        QuantityUnit, SkillDomain, IntentAction, SlotProvenance, ActorKind, Currency,
        PhysicalAuthenticity, LocationPrecision, CropSeason, AvailabilityStatus, JobState,
        // Common
        UuidV7, DecimalString, QuantityMeasurement, FieldError, ProblemDetails,
        CursorPageQuery, ActorRef, CanonicalEventEnvelope,
        // AI
        ProposalOnlyTrue, Slot, ProposedEdge, Intent, Interpretation,
        // Domain
        QuoteLine, DecisionGate, TimeWindow, QuoteScope, AvailabilitySnapshot, QuoteSnapshot,
        ConfirmQuoteRequest, ConfirmQuoteResponse, BookingCommandRequest, BookingTransitionResponse,
        OtpRequest, OtpChallengeResponse, OtpVerifyRequest, SessionResponse,
        ProfileResponse, UpdateProfileRequest, IdentityLinkRequest, IdentityLinkResponse, IdentityLinkVerifyRequest,
        ConsentGrantRequest, ConsentEventResponse, PrivacyRightsRequest, PrivacyRightsResponse,
        CreateFarmRequest, FarmResponse, CreatePlotRequest, UpdatePlotRequest, PlotResponse,
        CreateSeasonRequest, SeasonResponse, PostMessageRequest, AsyncJobAcceptedResponse,
        MediaInitRequest, MediaInitResponse, MediaCompleteRequest, MediaResponse,
        PlanCostSummary, PlanTaskSummary, ProposedRevisionRef, PlanResponse, CreatePlanRequest,
        AddPlanTaskRequest, TaskDependencyInput, AcceptPlanRevisionRequest, TaskOptionsQuery,
        ProviderResourceRequest, ProviderResourceResponse, AvailabilitySlotRequest,
        MaintenanceBlockRequest, RateCardRequest, CreateBatchRequest, BatchResponse,
        CreateSoilReportRequest, SoilReportResponse, SoilCorrectionRequest, SoilReviewDecisionRequest,
        BoundingBox, ExtractedLabelField, SeedSourceAttempt, CreateSeedCheckRequest, SeedCheckResponse,
        WarehouseOptionResponse, CreateIntakeRequest, IntakeOrderResponse, OfficialReceiptResponse,
        LenderOfferResponse, CreateReferralRequest, ReferralResponse, PaymentCheckoutRequest,
        PaymentResponse, RefundRequest, CashAckRequest, CreateSupportCaseRequest, SupportCaseResponse,
        SupportActionRequest, OpsDecisionRequest, OpsAuditEntry, WebhookAckResponse,
        HealthStatusResponse, InternalAiRequest, InternalToolRequest, InternalToolResponse,
    ))
)]
pub struct ApiDoc;

/// Returns the canonical OpenAPI 3.1.0 document.
pub fn openapi_document() -> utoipa::openapi::OpenApi {
    ApiDoc::openapi()
}
