/**
 * Canonical typed API client consuming ONLY generated OpenAPI contracts
 * from `crates/contracts/openapi/openapi.json` -> `src/lib/api/generated.ts`.
 */
import type {
  ActorProfile,
  AuditEntry,
  ConfirmQuoteRequest,
  ConfirmQuoteResponse,
  ConfirmTaskRequest,
  ConversationMessageRequest,
  ConversationMessageResponse,
  CreateSupportCaseRequest,
  FinanceCase,
  LogoutResponse,
  OpsDecisionRequest,
  OpsQueueSnapshot,
  PartnerAvailabilityPayload,
  PartnerInbox,
  PartnerJob,
  Plot,
  ProblemDetail,
  QuoteSnapshot,
  SeedCheck,
  SoilReport,
  SoilReviewSubmitRequest,
  SupportCase,
  UpdateAvailabilityRequest,
  WarehouseIntake,
  WorkPlan,
  WorkRequest,
} from "./generated";

const API_BASE = process.env.NEXT_PUBLIC_API_BASE_URL ?? "/api/v1";

export class ApiProblemError extends Error {
  public readonly problem: ProblemDetail;

  constructor(problem: ProblemDetail) {
    super(problem.detail || problem.title);
    this.name = "ApiProblemError";
    this.problem = problem;
  }
}

async function requestJson<TResponse>(
  path: string,
  options: {
    method?: "GET" | "POST";
    body?: unknown;
    idempotencyKey?: string;
    signal?: AbortSignal;
  } = {}
): Promise<TResponse> {
  const headers: Record<string, string> = {
    Accept: "application/json",
  };
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (options.idempotencyKey) {
    headers["Idempotency-Key"] = options.idempotencyKey;
  }

  const res = await fetch(`${API_BASE}${path}`, {
    method: options.method ?? "GET",
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
    credentials: "same-origin",
    cache: "no-store",
    signal: options.signal,
  });

  if (!res.ok) {
    let problem: ProblemDetail;
    try {
      problem = (await res.json()) as ProblemDetail;
    } catch {
      problem = {
        type: "https://api.khetraah.invalid/problems/http-error",
        title: `HTTP ${res.status}`,
        status: res.status,
        code: "HTTP_ERROR",
        detail: res.statusText || "Request failed",
        trace_id: "client-fallback",
        retryable: res.status >= 500 || res.status === 429,
      };
    }
    throw new ApiProblemError(problem);
  }

  return (await res.json()) as TResponse;
}

export const apiClient = {
  logout(): Promise<LogoutResponse> {
    return requestJson<LogoutResponse>("/auth/logout", { method: "POST" });
  },
  getMe(): Promise<ActorProfile> {
    return requestJson<ActorProfile>("/me");
  },
  listPlots(): Promise<{ items: Plot[] }> {
    return requestJson<{ items: Plot[] }>("/plots");
  },
  getPlan(planId: string): Promise<WorkPlan> {
    return requestJson<WorkPlan>(`/plans/${encodeURIComponent(planId)}`);
  },
  confirmPlanTask(
    planId: string,
    taskId: string,
    body: ConfirmTaskRequest,
    idempotencyKey: string
  ): Promise<WorkPlan> {
    return requestJson<WorkPlan>(
      `/plans/${encodeURIComponent(planId)}/tasks/${encodeURIComponent(taskId)}/confirm`,
      { method: "POST", body, idempotencyKey }
    );
  },
  getRequest(requestId: string): Promise<WorkRequest> {
    return requestJson<WorkRequest>(`/requests/${encodeURIComponent(requestId)}`);
  },
  getQuote(quoteId: string): Promise<QuoteSnapshot> {
    return requestJson<QuoteSnapshot>(`/quotes/${encodeURIComponent(quoteId)}`);
  },
  confirmQuote(
    quoteId: string,
    body: ConfirmQuoteRequest,
    idempotencyKey: string
  ): Promise<ConfirmQuoteResponse> {
    return requestJson<ConfirmQuoteResponse>(
      `/quotes/${encodeURIComponent(quoteId)}/confirm`,
      { method: "POST", body, idempotencyKey }
    );
  },
  submitConversationMessage(
    conversationId: string,
    body: ConversationMessageRequest,
    idempotencyKey: string
  ): Promise<ConversationMessageResponse> {
    return requestJson<ConversationMessageResponse>(
      `/conversations/${encodeURIComponent(conversationId)}/messages`,
      { method: "POST", body, idempotencyKey }
    );
  },
  getSoilReport(soilId: string): Promise<SoilReport> {
    return requestJson<SoilReport>(`/soil/${encodeURIComponent(soilId)}`);
  },
  submitSoilReview(
    soilId: string,
    body: SoilReviewSubmitRequest,
    idempotencyKey: string
  ): Promise<SoilReport> {
    return requestJson<SoilReport>(
      `/soil/${encodeURIComponent(soilId)}/submit-review`,
      { method: "POST", body, idempotencyKey }
    );
  },
  getSeedCheck(seedId: string): Promise<SeedCheck> {
    return requestJson<SeedCheck>(`/seed/${encodeURIComponent(seedId)}`);
  },
  requestSeedReview(seedId: string, idempotencyKey: string): Promise<SeedCheck> {
    return requestJson<SeedCheck>(
      `/seed/${encodeURIComponent(seedId)}/review`,
      { method: "POST", idempotencyKey }
    );
  },
  getWarehouseIntake(warehouseId: string): Promise<WarehouseIntake> {
    return requestJson<WarehouseIntake>(`/warehouses/${encodeURIComponent(warehouseId)}`);
  },
  getFinanceCase(financeId: string): Promise<FinanceCase> {
    return requestJson<FinanceCase>(`/finance/${encodeURIComponent(financeId)}`);
  },
  listSupportCases(): Promise<{ items: SupportCase[] }> {
    return requestJson<{ items: SupportCase[] }>("/support/cases");
  },
  createSupportCase(
    body: CreateSupportCaseRequest,
    idempotencyKey: string
  ): Promise<SupportCase> {
    return requestJson<SupportCase>("/support/cases", {
      method: "POST",
      body,
      idempotencyKey,
    });
  },
  getPartnerInbox(): Promise<PartnerInbox> {
    return requestJson<PartnerInbox>("/providers/inbox");
  },
  getPartnerAvailability(): Promise<PartnerAvailabilityPayload> {
    return requestJson<PartnerAvailabilityPayload>("/providers/availability");
  },
  updatePartnerAvailability(
    body: UpdateAvailabilityRequest,
    idempotencyKey: string
  ): Promise<PartnerAvailabilityPayload> {
    return requestJson<PartnerAvailabilityPayload>("/providers/availability", {
      method: "POST",
      body,
      idempotencyKey,
    });
  },
  acceptBooking(bookingId: string, idempotencyKey: string): Promise<PartnerJob> {
    return requestJson<PartnerJob>(
      `/bookings/${encodeURIComponent(bookingId)}/accept`,
      { method: "POST", idempotencyKey }
    );
  },
  getOpsQueues(): Promise<OpsQueueSnapshot> {
    return requestJson<OpsQueueSnapshot>("/ops/queues");
  },
  submitOpsDecision(
    body: OpsDecisionRequest,
    idempotencyKey: string
  ): Promise<AuditEntry> {
    return requestJson<AuditEntry>("/ops/review/decide", {
      method: "POST",
      body,
      idempotencyKey,
    });
  },
  getOpsAudit(): Promise<{ items: AuditEntry[] }> {
    return requestJson<{ items: AuditEntry[] }>("/ops/audit");
  },
};
