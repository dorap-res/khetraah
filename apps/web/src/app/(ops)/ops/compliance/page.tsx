"use client";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ConfirmActionDialog } from "@/components/ConfirmActionDialog";
import {
  LiveFeedbackRegion,
  useFeedbackAnnouncer,
} from "@/components/LiveFeedback";
import { ListSkeleton } from "@/components/AsyncListState";
import { StatusBadge } from "@/components/StatusBadge";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { usePilotMutation } from "@/hooks/usePilotMutation";
import { useLocale } from "@/lib/i18n/LocaleProvider";
import {
  apiFetch,
  getErrorDetail,
  type ChecklistResponse,
  type ComplianceSnapshot,
} from "@/lib/api";

interface Change {
  path: string;
  body: Record<string, unknown>;
  success: string;
  title: string;
  description: string;
  details: { label: string; value: string }[];
  trigger: HTMLElement | null;
}

export default function Compliance() {
  const {
    settings: { ops },
    t,
    ui,
  } = useLocale();
  const { requestJson, busy } = usePilotMutation();
  const { status, error, announceError, announceStatus } =
    useFeedbackAnnouncer();
  const { isOffline, reportApiSuccess, reportApiFailure } = useOnlineStatus();
  const [data, setData] = useState<ComplianceSnapshot>();
  const [action, setAction] = useState<Change>();
  const [invalid, setInvalid] = useState("");
  const [changeReason, setChangeReason] = useState("");
  const [reason, setReason] = useState("");
  const [loading, setLoading] = useState(true);
  const [gate, setGate] = useState<ChecklistResponse>();
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const response = await apiFetch("/api/v1/ops/compliance");
      if (!response.ok) throw new Error();
      setData(await response.json());
      reportApiSuccess();
    } catch {
      reportApiFailure();
      announceError(ops.failed);
    } finally {
      setLoading(false);
    }
  }, [reportApiFailure, reportApiSuccess, announceError, ops]);
  useEffect(() => {
    void load();
  }, [load]);
  const disabled = busy || isOffline || loading;
  async function save(
    path: string,
    body: Record<string, unknown>,
    success: string,
    method: "POST" | "PUT" = "POST",
  ) {
    if (disabled) return;
    try {
      const result = await requestJson(`/api/v1/ops/${path}`, body, {
        method,
        parseJson: false,
      });
      if (!result.ok) {
        announceError(getErrorDetail(result.data, ops.failed));
        return;
      }
      announceStatus(success);
      setReason("");
      setChangeReason("");
      setGate(undefined);
      await load();
    } catch {
      reportApiFailure();
      announceError(t.offline.connectionError);
    } finally {
      setAction(undefined);
    }
  }
  const fields = [
    ["raw_media_days", "rawMediaDays", ops.rawMedia],
    ["unverified_drafts_days", "draftsDays", ops.drafts],
    ["transcripts_days", "transcriptsDays", ops.transcripts],
  ] as const;
  const holds = [
    ["subject_id", ops.subject],
    ["resource_scope", ops.scope],
    ["legal_basis", ops.basis],
    ["plain_language_explanation", ops.explanation],
  ] as const;
  function update(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!data) return;
    const form = new FormData(event.currentTarget);
    const body: Record<string, unknown> = {
      reason: changeReason.trim(),
      ai_checkpoint_ttl_hours: data.retention_policy.ai_checkpoint_ttl_hours,
      audit_and_financial_days: data.retention_policy.audit_and_financial_days,
    };
    for (const [name] of fields) {
      const value = Number(form.get(name));
      if (!Number.isInteger(value) || value < 1) {
        setInvalid(name);
        announceError(ops.invalid);
        return;
      }
      body[name] = value;
    }
    setInvalid("");
    void save("retention-policy", body, ops.saved, "PUT");
  }
  function place(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const body = Object.fromEntries(
      holds.map(([name]) => [name, String(form.get(name)).trim()]),
    );
    setAction({
      path: "legal-holds",
      body,
      success: ops.held,
      title: ops.hold,
      description: ops.holdNotice,
      details: holds.map(([name, label]) => ({ label, value: body[name] })),
      trigger: document.activeElement as HTMLElement,
    });
  }
  async function check() {
    setGate(undefined);
    try {
      const response = await apiFetch("/api/v1/finance/checklist");
      if (!response.ok) throw new Error();
      setGate(await response.json());
    } catch {
      announceError(ops.failed);
    }
  }
  return (
    <>
      <LiveFeedbackRegion status={status} error={error} />
      {isOffline && (
        <div className="banner banner-danger">{t.offline.banner}</div>
      )}
      {(!data || isOffline) && !loading && (
        <button className="btn" onClick={() => void load()}>
          {t.offline.retryButton}
        </button>
      )}
      {loading && <ListSkeleton label={ops.compliance} />}
      {data && (
        <div className="grid">
          <section className="card">
            <h2>{ops.save}</h2>
            <form
              key={data.retention_policy.policy_version}
              onSubmit={update}
              noValidate
            >
              {fields.map(([name, id, label]) => (
                <div className="field" key={name}>
                  <label htmlFor={id}>{label}</label>
                  <input
                    id={id}
                    name={name}
                    type="number"
                    min={1}
                    defaultValue={data.retention_policy[name]}
                    aria-invalid={invalid === name}
                    aria-describedby={
                      invalid === name ? `${id}-error` : undefined
                    }
                    onChange={() => setInvalid("")}
                  />
                  {invalid === name && (
                    <p className="field-error" id={`${id}-error`}>
                      {ops.invalid}
                    </p>
                  )}
                </div>
              ))}
              <label className="field">
                {ops.reason}
                <input
                  value={changeReason}
                  onChange={(e) => setChangeReason(e.target.value)}
                  required
                />
              </label>
              <button
                className="btn"
                disabled={disabled || !changeReason.trim()}
              >
                {ops.save}
              </button>
            </form>
            <h3>{ops.hold}</h3>
            <form onSubmit={place}>
              {holds.map(([name, label]) => (
                <label className="field" key={name}>
                  {label}
                  <input name={name} required pattern=".*\S.*" />
                </label>
              ))}
              <button className="btn btn-secondary" disabled={disabled}>
                {ops.hold}
              </button>
            </form>
            <h3>{ops.holds}</h3>
            {data.active_legal_holds.length > 0 && (
              <label className="field">
                {ops.actionReason}
                <input
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              </label>
            )}
            {!data.active_legal_holds.length && <p>{ui.empty}</p>}
            {data.active_legal_holds.map((hold) => (
              <article className="list-item" key={hold.hold_id}>
                <strong>
                  {hold.subject_id} · {hold.resource_scope}
                </strong>
                <p>{hold.legal_basis}</p>
                <button
                  className="btn btn-danger"
                  disabled={disabled || !reason.trim()}
                  onClick={(e) =>
                    setAction({
                      path: `legal-holds/${hold.hold_id}/release`,
                      body: { reason },
                      title: ops.release,
                      description: ops.releaseNotice,
                      success: ops.released,
                      trigger: e.currentTarget,
                      details: [
                        { label: ops.subject, value: hold.subject_id },
                        { label: ops.scope, value: hold.resource_scope },
                        { label: ops.reason, value: reason },
                      ],
                    })
                  }
                >
                  {ops.release}
                </button>
              </article>
            ))}
          </section>
          <section className="card">
            <h2>{data.tenant.tenant_brand_name}</h2>
            <p>
              {data.tenant.allowed_domain} · {data.tenant.pilot_disclaimer}
            </p>
            <h3>{ops.flags}</h3>
            {data.feature_flags.map((flag) => (
              <article key={JSON.stringify(flag.key)} className="list-item">
                <strong>
                  {flag.key.region} / {flag.key.category} / {flag.key.channel}
                </strong>{" "}
                <StatusBadge
                  status={flag.enabled ? "ENABLED" : "HARD-CLOSED"}
                  label={flag.enabled ? ops.enabled : ops.closed}
                />
                <p className="muted">{flag.reason}</p>
              </article>
            ))}
            <button
              className="btn btn-secondary"
              disabled={disabled}
              onClick={() => void check()}
            >
              {ops.finance}
            </button>
            {gate && (
              <p role="status" className="banner">
                {gate.finance_gate_status} · {gate.official_manual_pathway}
              </p>
            )}
            <h3>{ops.approvals}</h3>
            {data.approvals.map((a) => (
              <article className="list-item" key={a.approval_id}>
                <strong>{a.gate_key}</strong> <StatusBadge status={a.status} />
                <p>
                  {a.document_ref} · {a.approver_name}
                </p>
              </article>
            ))}
            <h3>{ops.partners}</h3>
            <label className="field">
              {ops.actionReason}
              <input
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </label>
            {data.partners.map((p) => (
              <article key={p.partner_id} className="list-item">
                <strong>{p.partner_name}</strong>{" "}
                <StatusBadge status={p.status} />
                <p>
                  {p.kind} · {p.hosting_region} ·{" "}
                  {p.dpa_document_ref ?? ops.pending}
                </p>
                {p.status === "APPROVED" && (
                  <button
                    className="btn btn-danger"
                    disabled={disabled || !reason.trim()}
                    onClick={(e) =>
                      setAction({
                        path: `partners/${encodeURIComponent(p.partner_id)}/revoke`,
                        body: { reason },
                        title: ops.revoke,
                        description: ops.revokeNotice,
                        success: ops.revoked,
                        trigger: e.currentTarget,
                        details: [
                          { label: ops.partner, value: p.partner_name },
                          { label: ops.reason, value: reason },
                        ],
                      })
                    }
                  >
                    {ops.revoke}
                  </button>
                )}
              </article>
            ))}
          </section>
        </div>
      )}
      <ConfirmActionDialog
        open={!!action}
        title={action?.title ?? ""}
        description={action?.description ?? ""}
        details={action?.details}
        confirmLabel={action?.title ?? ""}
        cancelLabel={t.dialog.cancel}
        variant="danger"
        pending={busy}
        disabled={disabled}
        returnFocusTo={action?.trigger}
        onCancel={() => setAction(undefined)}
        onConfirm={() =>
          action && save(action.path, action.body, action.success)
        }
      />
    </>
  );
}
