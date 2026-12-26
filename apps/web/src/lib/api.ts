export const API_BASE =
  process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8080";

export type ServiceKind = "MACHINERY" | "LABOUR";
export type RateBasis = "HOUR" | "WORKER_DAY" | "ACRE" | "JOB" | "FIXED";
export type PaymentMethod = "CASH_DUAL_ACK" | "CONTRACTED_PSP";
export type ExplicitAiAction =
  | "TAP_SPEAK"
  | "UPLOAD_SOIL_CARD"
  | "UPLOAD_SEED_PACK";

export interface QuoteLine {
  label: string;
  rate_paise: number;
  quantity: number;
  basis: RateBasis;
  amount_paise: number;
}

export interface QuoteBreakdown {
  quote_id: string;
  price_type: string;
  lines: QuoteLine[];
  subtotal_paise: number;
  transport_paise: number;
  platform_fee_paise: number;
  total_paise: number;
  currency: string;
}

export interface WorkRequestRecord {
  request_id: string;
  cluster_id: string;
  farmer_id: string;
  plot_id: string;
  plot_label: string;
  area_acres_display: string;
  area_ha_display: string;
  service_kind: ServiceKind;
  operation: string;
  quantity: number;
  rate_basis: RateBasis;
  state: string;
  intake_channel: string;
  preferred_payment_method: PaymentMethod;
  quote: QuoteBreakdown;
  assisted_by_fpo_id: string | null;
  farmer_confirmed: boolean;
  python_ai_invoked: boolean;
  ai_cost_paise: number;
  created_at: string;
}

export interface StructuredIntakeResponse {
  record: WorkRequestRecord;
  idempotent_replay: boolean;
  python_ai_calls_made: number;
  stt_tts_calls_made: number;
}

export interface CashSettlementRecord {
  work_request_id: string;
  cluster_id: string;
  provider_id: string;
  status:
    | "AWAITING_COUNTERPARTY_ACK"
    | "RECONCILED_CASH"
    | "AMOUNT_MISMATCH_DISPUTED";
  farmer_ack_paise: number | null;
  provider_ack_paise: number | null;
  agreed_platform_fee_paise: number;
  digital_transfer_claimed: boolean;
  funds_held_by_platform: boolean;
  psp_fee_paise: number;
  journal_entry: {
    entry_id: string;
    total_debit_paise: number;
    total_credit_paise: number;
    balanced: boolean;
    funds_held_by_platform: boolean;
    digital_transfer_claimed: boolean;
  } | null;
}

export interface FpoOpsTicket {
  ticket_id: string;
  cluster_id: string;
  severity: string;
  status: string;
  title: string;
  summary: string;
  assigned_fpo_associate: string;
  escalated_to_oncall: boolean;
  deadline_at: string;
  acknowledged_at: string | null;
  support_minutes_logged: number;
}

export interface FpoClusterCostModel {
  cluster_id: string;
  fpo_partner_name: string;
  seasonal_stipend_paise: number;
  revenue_share_bps: number;
  shared_infra_and_compliance_paise: number;
  total_fixed_cluster_cost_paise: number;
  meets_lean_fixed_cost_target: boolean;
}

export interface ProviderFeeInvoice {
  invoice_id: string;
  cluster_id: string;
  provider_id: string;
  billing_period_label: string;
  order_count: number;
  total_platform_fee_paise: number;
  psp_fees_saved_paise: number;
  status: string;
  funds_held_by_platform: boolean;
}

export interface ClusterTelemetrySummary {
  cluster_id: string;
  completed_orders: number;
  failed_or_ineligible_requests: number;
  structured_form_orders: number;
  voice_fallback_orders: number;
  fpo_assisted_orders: number;
  cash_settled_orders: number;
  psp_settled_orders: number;
  cash_share_percent_x100: number;
  voice_fallback_rate_percent_x100: number;
  total_revenue_paise: number;
  total_ai_cost_paise: number;
  total_messaging_cost_paise: number;
  total_support_minutes: number;
  total_support_cost_paise: number;
  total_psp_fee_paise: number;
  total_cancellation_reserve_paise: number;
  total_variable_cost_paise: number;
  ai_messaging_support_per_completed_paise: number;
  variable_cost_reduction_vs_baseline_percent_x100: number;
  avg_support_minutes_per_case_x100: number;
  voice_critical_slot_accuracy_percent_x100: number;
  complaint_sla_ack_percent_x100: number;
  contribution_before_fixed_paise: number;
  fixed_cluster_cost_paise: number;
  net_cluster_margin_paise: number;
  g5_economics_gate_passed: boolean;
  cost_model: FpoClusterCostModel;
}

export async function apiFetch<T>(
  path: string,
  init?: RequestInit
): Promise<{ ok: boolean; status: number; data: T }> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers || {}),
    },
    cache: "no-store",
  });
  const data = (await res.json()) as T;
  return { ok: res.ok, status: res.status, data };
}
