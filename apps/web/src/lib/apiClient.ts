import { API_BASE } from "./api";

const DEFAULT_TIMEOUT_MS = 10_000;

export interface ProblemDetails {
  type?: string;
  title?: string;
  status?: number;
  code?: string;
  detail?: string;
  trace_id?: string;
  retryable?: boolean;
  next?: string;
  suggested_action?: string;
}

export interface ApiSuccess<T> {
  ok: true;
  status: number;
  data: T;
  idempotencyKey?: string;
}

export interface ApiFailure {
  ok: false;
  status: number;
  problem: ProblemDetails | null;
  message: string;
  isNetworkError: boolean;
  isTimeout: boolean;
  idempotencyKey?: string;
}

export type ApiResult<T> = ApiSuccess<T> | ApiFailure;

export interface ApiRequestOptions {
  method?: "GET" | "POST" | "PUT";
  body?: Record<string, unknown>;
  timeoutMs?: number;
  idempotencyKey?: string;
  fallbackError?: string;
}

export function generateIdempotencyKey(): string {
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.randomUUID === "function"
  ) {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (
    typeof crypto !== "undefined" &&
    typeof crypto.getRandomValues === "function"
  ) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(
    "",
  );
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function sanitizeUserText(value: string): string {
  return value
    .replace(
      /https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?/gi,
      "the pilot server",
    )
    .trim();
}

function humanizeSuggestedAction(raw: string): string {
  const trimmed = raw.trim();
  if (/^[A-Z0-9_]+$/.test(trimmed)) {
    const words = trimmed.toLowerCase().split("_").filter(Boolean);
    if (words.length === 0) return trimmed;
    words[0] = words[0].charAt(0).toUpperCase() + words[0].slice(1);
    return words.join(" ");
  }
  return sanitizeUserText(trimmed);
}

function parseProblemDetails(raw: unknown): ProblemDetails | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return null;
  }
  const record = raw as Record<string, unknown>;
  const problem: ProblemDetails = {};
  if (typeof record.type === "string") problem.type = record.type;
  if (typeof record.title === "string") problem.title = record.title;
  if (typeof record.status === "number") problem.status = record.status;
  if (typeof record.code === "string") problem.code = record.code;
  if (typeof record.detail === "string") problem.detail = record.detail;
  if (typeof record.trace_id === "string") problem.trace_id = record.trace_id;
  if (typeof record.retryable === "boolean")
    problem.retryable = record.retryable;
  if (typeof record.next === "string") problem.next = record.next;
  if (typeof record.suggested_action === "string") {
    problem.suggested_action = record.suggested_action;
  }

  if (
    problem.title ||
    problem.detail ||
    problem.code ||
    problem.next ||
    problem.suggested_action
  ) {
    return problem;
  }
  return null;
}

export function formatProblemDetails(
  problem: ProblemDetails | null,
  fallback: string,
): string {
  if (!problem) {
    return sanitizeUserText(fallback);
  }
  const title = problem.title ? sanitizeUserText(problem.title) : "";
  const detail = problem.detail ? sanitizeUserText(problem.detail) : "";
  const rawAction = problem.suggested_action ?? problem.next ?? "";
  const suggestedAction = rawAction ? humanizeSuggestedAction(rawAction) : "";

  let base = "";
  if (title && detail) {
    base = detail.toLowerCase().startsWith(title.toLowerCase())
      ? detail
      : `${title}: ${detail}`;
  } else if (detail) {
    base = detail;
  } else if (title) {
    base = title;
  } else {
    base = sanitizeUserText(fallback);
  }

  if (suggestedAction) {
    return `${base} Suggested action: ${suggestedAction}.`;
  }
  return base;
}

async function readJsonSafe(res: Response): Promise<unknown> {
  try {
    const text = await res.text();
    if (!text.trim()) {
      return null;
    }
    return JSON.parse(text) as unknown;
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") throw error;
    return null;
  }
}

export async function apiRequest<T = Record<string, unknown>>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<ApiResult<T>> {
  const {
    method = "GET",
    body,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    fallbackError = "The request could not be completed. Please try again.",
  } = options;

  const isWrite = method === "POST" || method === "PUT";
  const idempotencyKey = isWrite
    ? (options.idempotencyKey ?? generateIdempotencyKey())
    : undefined;

  const headers: Record<string, string> = {};
  if (isWrite) {
    headers["Content-Type"] = "application/json";
    if (idempotencyKey) {
      headers["Idempotency-Key"] = idempotencyKey;
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort();
  }, timeoutMs);

  try {
    const res = await fetch(`${API_BASE}${path}`, {
      method,
      credentials: "include",
      headers,
      body: isWrite && body !== undefined ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });

    const parsed = await readJsonSafe(res);

    if (!res.ok) {
      const problem = parseProblemDetails(parsed);
      return {
        ok: false,
        status: res.status,
        problem,
        message: formatProblemDetails(problem, fallbackError),
        isNetworkError: false,
        isTimeout: false,
        idempotencyKey,
      };
    }

    return {
      ok: true,
      status: res.status,
      data: parsed as T,
      idempotencyKey,
    };
  } catch (err) {
    const isTimeout =
      err instanceof Error &&
      (err.name === "AbortError" ||
        err.message.toLowerCase().includes("abort"));
    return {
      ok: false,
      status: 0,
      problem: null,
      message: isTimeout
        ? "The request timed out before the pilot server responded. You can safely retry."
        : "You are offline or the pilot server is unreachable. Changes cannot be sent until connection returns.",
      isNetworkError: true,
      isTimeout,
      idempotencyKey,
    };
  } finally {
    clearTimeout(timer);
  }
}

export function apiGet<T>(
  path: string,
  options: Omit<ApiRequestOptions, "method" | "body" | "idempotencyKey"> = {},
): Promise<ApiResult<T>> {
  return apiRequest<T>(path, { ...options, method: "GET" });
}

export function apiMutate<T = Record<string, unknown>>(
  path: string,
  body: Record<string, unknown>,
  options: {
    method?: "POST" | "PUT";
    timeoutMs?: number;
    idempotencyKey?: string;
    fallbackError?: string;
  } = {},
): Promise<ApiResult<T>> {
  return apiRequest<T>(path, {
    ...options,
    method: options.method ?? "POST",
    body,
  });
}
