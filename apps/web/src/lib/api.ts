export const API_BASE = "";

export interface JsonResponse<T> {
  ok: boolean;
  status: number;
  data: T | null;
}

export async function readJsonSafe(
  res: Response
): Promise<Record<string, unknown> | null> {
  try {
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return null;
  }
}

export async function apiFetch(
  path: string,
  init: RequestInit = {}
): Promise<Response> {
  return fetch(`${API_BASE}${path}`, {
    ...init,
    signal: init.signal ?? withDeadline(undefined, 10_000),
    credentials: "include",
  });
}

// One signal for "the caller cancelled or the deadline passed". AbortSignal.any needs
// Safari 17.4+ and Chrome 116+, so older phones get an equivalent controller.
export function withDeadline(
  signal: AbortSignal | undefined,
  ms: number,
): AbortSignal {
  if (typeof AbortSignal.timeout === "function") {
    if (!signal) return AbortSignal.timeout(ms);
    if (typeof AbortSignal.any === "function")
      return AbortSignal.any([signal, AbortSignal.timeout(ms)]);
  }
  const controller = new AbortController();
  const abort = (reason?: unknown) => {
    if (!controller.signal.aborted) controller.abort(reason);
  };
  const timer = setTimeout(
    () => abort(new DOMException("The deadline passed", "TimeoutError")),
    ms,
  );
  controller.signal.addEventListener("abort", () => clearTimeout(timer), {
    once: true,
  });
  if (signal) {
    if (signal.aborted) abort(signal.reason);
    else
      signal.addEventListener("abort", () => abort(signal.reason), {
        once: true,
      });
  }
  return controller.signal;
}

export async function requestJson<T = Record<string, unknown>>(
  path: string,
  body: Record<string, unknown>,
  options: { method?: "POST" | "PUT" | "DELETE"; parseJson?: boolean } = {}
): Promise<JsonResponse<T>> {
  const { method = "POST", parseJson = true } = options;
  const res = await apiFetch(path, {
    method,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data =
    parseJson || !res.ok ? ((await readJsonSafe(res)) as T | null) : null;
  return { ok: res.ok, status: res.status, data };
}

export function getErrorDetail(
  data: { detail?: unknown } | null,
  fallback: string
): string {
  return typeof data?.detail === "string" && data.detail.trim().length > 0
    ? data.detail
    : fallback;
}

const inrFormatter = new Intl.NumberFormat("en-IN", {
  style: "currency",
  currency: "INR",
  maximumFractionDigits: 0,
});

export function formatInr(rupees: number): string {
  return inrFormatter.format(Number.isFinite(rupees) ? rupees : 0);
}

export function formatInrFromPaise(paise?: number): string {
  return typeof paise === "number" && Number.isFinite(paise)
    ? formatInr(paise / 100)
    : "—";
}

export interface TenantBranding {
  tenant_brand_name: string;
  allowed_domain: string;
  invite_only: boolean;
  public_store_listing_enabled: boolean;
  trademark_clearance_approved: boolean;
  pilot_disclaimer: string;
}

export interface RetentionPolicy {
  policy_version: number;
  raw_media_days: number;
  unverified_drafts_days: number;
  transcripts_days: number;
  ai_checkpoint_ttl_hours: number;
  audit_and_financial_days: number;
  updated_by: string;
  reason: string;
}

export interface ApprovalRecord {
  approval_id: string;
  gate_key: string;
  status: string;
  approver_name: string;
  document_ref: string;
  expires_at: string | null;
}

export interface PartnerRecord {
  partner_id: string;
  partner_name: string;
  kind: string;
  status: string;
  dpa_document_ref: string | null;
  hosting_region: string;
  dpdp_controls_validated: boolean;
  no_training_on_farmer_data: boolean;
  revoked_reason: string | null;
}

export interface FeatureFlag {
  key: { region: string; category: string; channel: string };
  enabled: boolean;
  reason: string;
}

export interface LegalHold {
  hold_id: string;
  subject_id: string;
  resource_scope: string;
  legal_basis: string;
  plain_language_explanation: string;
  active: boolean;
}

export interface ComplianceSnapshot {
  tenant: TenantBranding;
  retention_policy: RetentionPolicy;
  approvals: ApprovalRecord[];
  partners: PartnerRecord[];
  feature_flags: FeatureFlag[];
  active_legal_holds: LegalHold[];
}

export interface CrewProfile {
  confirmed_by_date?: Record<string,number>;
  crew_id: string;
  crew_name: string;
  region: string;
  capacity: number;
  wage_paise: number;
  statutory_min_wage_paise: number;
  labour_terms_version: string;
}

export interface ConsentRecord {
  field_scope?: string[];
  granted_at?: string;
  consent_id: string;
  subject_id: string;
  purpose: string;
  recipient: string;
  status: string;
  policy_version: string;
}

export interface ChecklistResponse {
  finance_gate_status: string;
  outbound_referral_enabled: boolean;
  educational_checklist: string[];
  borrower_rights_notices: string[];
  official_manual_pathway: string;
}

export interface AuditEvent {
  event_id: string;
  occurred_at: string;
  actor_id: string;
  action: string;
  resource_type: string;
  resource_id: string;
  outcome: string;
  reason: string;
}
