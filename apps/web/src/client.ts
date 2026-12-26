import type { components, paths } from "./generated/api";

export type ApiPaths = paths;
export type ApiSchemas = components["schemas"];
export type ProblemDetails = ApiSchemas["ProblemDetails"];
export type QuoteSnapshot = ApiSchemas["QuoteSnapshot"];
export type QuoteLine = ApiSchemas["QuoteLine"];
export type DecisionGate = ApiSchemas["DecisionGate"];
export type PlanResponse = ApiSchemas["PlanResponse"];
export type BookingState = ApiSchemas["BookingState"];
export type RiskOverlay = ApiSchemas["RiskOverlay"];
export type SeedLookupState = ApiSchemas["SeedLookupState"];
export type SoilReportState = ApiSchemas["SoilReportState"];

export interface ClientConfig {
  baseUrl: string;
  getCsrfToken?: () => string | undefined;
}

export class ApiError extends Error {
  public readonly problem: ProblemDetails;

  constructor(problem: ProblemDetails) {
    super(`${problem.status} ${problem.code}: ${problem.detail}`);
    this.name = "ApiError";
    this.problem = problem;
  }
}

export class KhetRaahClient {
  private readonly baseUrl: string;
  private readonly getCsrfToken?: () => string | undefined;

  constructor(config: ClientConfig) {
    this.baseUrl = config.baseUrl.replace(/\/$/, "");
    this.getCsrfToken = config.getCsrfToken;
  }

  async getPlan(planId: string): Promise<PlanResponse> {
    return this.request<PlanResponse>(`/api/v1/plans/${encodeURIComponent(planId)}`, {
      method: "GET",
    });
  }

  async getQuote(quoteId: string): Promise<QuoteSnapshot> {
    return this.request<QuoteSnapshot>(`/api/v1/quotes/${encodeURIComponent(quoteId)}`, {
      method: "GET",
    });
  }

  async confirmQuote(
    quoteId: string,
    idempotencyKey: string,
    body: ApiSchemas["ConfirmQuoteRequest"],
  ): Promise<ApiSchemas["ConfirmQuoteResponse"]> {
    return this.request<ApiSchemas["ConfirmQuoteResponse"]>(
      `/api/v1/quotes/${encodeURIComponent(quoteId)}/confirm`,
      {
        method: "POST",
        headers: { "Idempotency-Key": idempotencyKey },
        body: JSON.stringify(body),
      },
    );
  }

  private async request<T>(path: string, init: RequestInit): Promise<T> {
    const headers = new Headers(init.headers);
    headers.set("Accept", "application/json");
    if (init.body) {
      headers.set("Content-Type", "application/json");
    }
    const csrf = this.getCsrfToken?.();
    if (csrf) {
      headers.set("X-CSRF-Token", csrf);
    }

    const res = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers,
      credentials: "include",
    });
    const payload = await res.json();
    if (!res.ok) {
      throw new ApiError(payload as ProblemDetails);
    }
    return payload as T;
  }
}
