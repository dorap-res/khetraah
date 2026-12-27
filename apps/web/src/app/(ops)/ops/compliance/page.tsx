"use client";

import { EmptyListState, ListSkeleton } from "@/components/AsyncListState";
import { useCallback, useEffect, useState } from "react";
import { EntityActionCard } from "@/components/EntityActionCard";
import {
  ConfirmActionDialog,
  type ConfirmActionDetail,
} from "@/components/ConfirmActionDialog";
import {
  RecordSummaryCard,
  type RecordSummaryCardProps,
} from "@/components/RecordSummaryCard";
import { StatusBadge } from "@/components/StatusBadge";
import { TrustBanner } from "@/components/TrustBanner";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import {
  LiveFeedbackRegion,
  useFeedbackAnnouncer,
} from "@/components/LiveFeedback";
import {
  apiFetch,
  getErrorDetail,
  requestJson,
  type AuditEvent,
  type ComplianceSnapshot,
  type PartnerRecord,
} from "@/lib/api";

interface PendingConfirmation {
  title: string;
  description: string;
  details: ConfirmActionDetail[];
  confirmLabel: string;
  variant: "danger" | "primary";
  triggerEl: HTMLElement | null;
  execute: () => Promise<void>;
}

export default function OpsCompliancePage() {
  const [snapshot, setSnapshot] = useState<ComplianceSnapshot | null>(null);
  const [audit, setAudit] = useState<AuditEvent[]>([]);
  const [rawMediaDays, setRawMediaDays] = useState(30);
  const [draftsDays, setDraftsDays] = useState(30);
  const [transcriptsDays, setTranscriptsDays] = useState(180);
  const [legalHoldSubjectId, setLegalHoldSubjectId] =
    useState("farmer_pilot_001");
  const [diagnosticRecord, setDiagnosticRecord] =
    useState<RecordSummaryCardProps | null>(null);
  const [pendingConfirmation, setPendingConfirmation] =
    useState<PendingConfirmation | null>(null);
  const [isConfirming, setIsConfirming] = useState(false);

  const { status, error, announceStatus, announceError } =
    useFeedbackAnnouncer();
  const { isOffline, reportApiSuccess, reportApiFailure } = useOnlineStatus();

  const [loading, setLoading] = useState(true);
  const loadCompliance = useCallback(async () => {
    setLoading(true);
    try {
      const [snapRes, auditRes] = await Promise.all([
        apiFetch("/api/v1/ops/compliance"),
        apiFetch("/api/v1/ops/audit"),
      ]);
      if (snapRes.ok) {
        const snap = (await snapRes.json()) as ComplianceSnapshot;
        setSnapshot(snap);
        setRawMediaDays(snap.retention_policy.raw_media_days);
        setDraftsDays(snap.retention_policy.unverified_drafts_days);
        setTranscriptsDays(snap.retention_policy.transcripts_days);
      }
      if (auditRes.ok) {
        setAudit((await auditRes.json()) as AuditEvent[]);
      }
      reportApiSuccess();
    } catch {
      reportApiFailure();
    } finally {
      setLoading(false);
    }
  }, [reportApiSuccess, reportApiFailure]);

  useEffect(() => {
    void loadCompliance();
    const retry = () => void loadCompliance();
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [loadCompliance]);

  async function handleUpdateRetention() {
    try {
      const { ok, data } = await requestJson(
        "/api/v1/ops/retention-policy",
        {
          reason: "Updated DPDP retention schedule via Ops console",
          raw_media_days: Number(rawMediaDays),
          unverified_drafts_days: Number(draftsDays),
          transcripts_days: Number(transcriptsDays),
          ai_checkpoint_ttl_hours: 24,
          audit_and_financial_days: 2555,
        },
        { method: "PUT", parseJson: false }
      );
      if (!ok) {
        announceError(
          getErrorDetail(data, "Failed to update DPDP retention schedule.")
        );
        return;
      }
      announceStatus(
        "DPDP retention schedule updated at runtime without code redeployment."
      );
      await loadCompliance();
    } catch {
      reportApiFailure();
      announceError(
        "Unable to reach Rust compliance API while updating retention policy."
      );
    }
  }

  async function handlePlaceLegalHold() {
    const targetSubject = legalHoldSubjectId.trim() || "farmer_pilot_001";
    try {
      const { ok, data } = await requestJson(
        "/api/v1/ops/legal-holds",
        {
          subject_id: targetSubject,
          resource_scope: "dispute_case_001",
          legal_basis: "Open wage dispute statutory preservation",
          plain_language_explanation:
            "Your case transcript is temporarily preserved until the open wage dispute is resolved.",
        },
        { parseJson: false }
      );
      if (!ok) {
        announceError(
          getErrorDetail(data, "Failed to place dispute legal hold.")
        );
        return;
      }
      announceStatus(
        `Legal hold placed on dispute_case_001 for ${targetSubject}.`
      );
      await loadCompliance();
    } catch {
      reportApiFailure();
      announceError(
        "Unable to reach Rust compliance API while placing legal hold."
      );
    }
  }

  async function handleRevokePartner(partnerId: string) {
    try {
      const { ok, data } = await requestJson(
        `/api/v1/ops/partners/${partnerId}/revoke`,
        {
          reason: "Revoked via Ops compliance console",
        },
        { parseJson: false }
      );
      if (!ok) {
        announceError(
          getErrorDetail(data, `Failed to revoke partner '${partnerId}'.`)
        );
        return;
      }
      announceStatus(`Partner '${partnerId}' revoked immediately.`);
      await loadCompliance();
    } catch {
      reportApiFailure();
      announceError(
        "Unable to reach Rust compliance API while revoking partner."
      );
    }
  }

  async function handleVerifyFin04Blocked() {
    try {
      const { ok, status: httpStatus, data } = await requestJson<{
        detail?: string;
        code?: string;
        trace_id?: string;
      }>("/api/v1/finance/referrals", {
        context: {
          region: "MH-PUNE-KHED",
          channel: "PWA",
          partner_id: "demo_regulated_lender",
        },
        subject_id: legalHoldSubjectId.trim() || "farmer_pilot_001",
        receipt_id: "WDRA-MH-2026-001",
        offer_id: "offer_demo_1",
        consent_id: "00000000-0000-0000-0000-000000000001",
        acknowledge_offer_terms_hash: "demo_kfs_hash",
      });
      setDiagnosticRecord({
        title: "FIN-04 Gate Diagnostic",
        badgeStatus:
          httpStatus === 403
            ? "BLOCKED_NO_OUTBOUND_REFERRAL"
            : "UNEXPECTED_RESPONSE",
        badgeLabel:
          httpStatus === 403
            ? "BLOCKED — NO OUTBOUND REFERRAL"
            : "CHECK RESPONSE",
        badgeTone: "closed",
        subtitle: data?.detail ?? `Referral check returned HTTP ${httpStatus}.`,
        rows: [
          { label: "HTTP Status", value: String(httpStatus) },
          { label: "Gate Code", value: String(data?.code ?? "—") },
          {
            label: "Outcome",
            value:
              httpStatus === 403
                ? "Blocked (No Outbound Referral)"
                : "Review required",
          },
          { label: "Trace ID", value: String(data?.trace_id ?? "—") },
        ],
        rawPayload: { http_status: httpStatus, response: data },
      });
      if (!ok) {
        announceError(
          getErrorDetail(
            data,
            `Live lender referral blocked by RBI finance gate (HTTP ${httpStatus}).`
          )
        );
      } else {
        announceStatus(`Live referral check completed (HTTP ${httpStatus}).`);
      }
      await loadCompliance();
    } catch {
      reportApiFailure();
      announceError(
        "Unable to reach Rust compliance API while verifying FIN-04 gate."
      );
    }
  }

  function requestRevokePartner(
    partner: PartnerRecord,
    triggerEl: HTMLElement | null
  ) {
    setPendingConfirmation({
      title: "Confirm Partner DPA Revocation",
      description:
        "Revoking this partner immediately disables vendor access across the compliance control plane and marks the DPA as REVOKED.",
      details: [
        { label: "Partner", value: `${partner.partner_name} (${partner.kind})` },
        {
          label: "DPA reference",
          value: partner.dpa_document_ref ?? "Pending",
        },
        { label: "Hosting region", value: partner.hosting_region },
      ],
      confirmLabel: "Revoke Partner",
      variant: "danger",
      triggerEl,
      execute: () => handleRevokePartner(partner.partner_id),
    });
  }

  async function handleConfirmPendingAction() {
    if (!pendingConfirmation || isConfirming || isOffline) {
      return;
    }
    setIsConfirming(true);
    try {
      await pendingConfirmation.execute();
    } finally {
      setIsConfirming(false);
      setPendingConfirmation(null);
    }
  }

  function handleCancelPendingAction() {
    if (isConfirming) {
      return;
    }
    setPendingConfirmation(null);
  }

  const partners = snapshot?.partners ?? [];
  const partnerTitleCounts = new Map<string, number>();
  for (const partner of partners) {
    const title = `${partner.partner_name} (${partner.kind})`;
    partnerTitleCounts.set(title, (partnerTitleCounts.get(title) ?? 0) + 1);
  }

  return (
    <>
      <LiveFeedbackRegion status={status} error={error} />
      {isOffline && (
        <div className="btn-row">
          <TrustBanner
            tone="warning"
            message="Offline — ops mutations paused. Reconnect and retry."
          />
          <button
            className="btn btn-secondary"
            onClick={() => void loadCompliance()}
          >
            Retry connection
          </button>
        </div>
      )}

      <div className="grid">
        <section className="card" aria-labelledby="ops-retention-heading">
          <h2 id="ops-retention-heading">
            DPDP Retention Policy &amp; Legal Holds (No Redeploy)
          </h2>
          <div className="field">
            <label htmlFor="rawMediaDays">Raw Media Retention (days)</label>
            <input
              id="rawMediaDays"
              className="num-tabular"
              type="number"
              value={rawMediaDays}
              onChange={(e) => setRawMediaDays(Number(e.target.value))}
            />
          </div>
          <div className="field">
            <label htmlFor="draftsDays">Unverified Drafts Retention (days)</label>
            <input
              id="draftsDays"
              className="num-tabular"
              type="number"
              value={draftsDays}
              onChange={(e) => setDraftsDays(Number(e.target.value))}
            />
          </div>
          <div className="field">
            <label htmlFor="transcriptsDays">Transcripts Retention (days)</label>
            <input
              id="transcriptsDays"
              className="num-tabular"
              type="number"
              value={transcriptsDays}
              onChange={(e) => setTranscriptsDays(Number(e.target.value))}
            />
          </div>
          <div className="field">
            <label htmlFor="legalHoldSubjectId">
              Legal Hold Target Subject ID
            </label>
            <input
              id="legalHoldSubjectId"
              value={legalHoldSubjectId}
              onChange={(e) => setLegalHoldSubjectId(e.target.value)}
            />
          </div>
          <div className="btn-row">
            <button
              className="btn"
              disabled={isOffline}
              onClick={() => void handleUpdateRetention()}
            >
              Save Retention Policy
            </button>
            <button
              className="btn btn-secondary"
              disabled={isOffline}
              onClick={() => void handlePlaceLegalHold()}
            >
              Place Dispute Legal Hold
            </button>
          </div>

          <h3>Region / Category / Channel Feature Flags</h3>
          {loading ? <ListSkeleton label="Loading feature flags" compact /> : !snapshot?.feature_flags?.length && (
            <EmptyListState message="No region or channel feature flags are loaded." onRetry={() => void loadCompliance()} />
          )}
          {(snapshot?.feature_flags ?? []).map((flag, i) => (
            <div key={i} className="list-item">
              <strong>
                {flag.key.region} / {flag.key.category} / {flag.key.channel}
              </strong>{" "}
              <StatusBadge
                status={flag.enabled ? "ENABLED" : "HARD-CLOSED"}
              />
              <div className="muted">{flag.reason}</div>
            </div>
          ))}

          <h3>Ops Gate Diagnostics</h3>
          <p className="muted">
            Verify that live lender referral endpoints remain hard-closed
            (NO_OUTBOUND_REFERRAL).
          </p>
          <div className="btn-row">
            <button
              className="btn btn-danger"
              disabled={isOffline}
              onClick={() => void handleVerifyFin04Blocked()}
            >
              Verify FIN-04 Live Referral Blocked
            </button>
          </div>
          {diagnosticRecord && (
            <div role="region" aria-labelledby="ops-diagnostic-heading">
              <h4 id="ops-diagnostic-heading">Diagnostic Result</h4>
              <RecordSummaryCard {...diagnosticRecord} />
            </div>
          )}
        </section>

        <section className="card" aria-labelledby="ops-partners-heading">
          <h2 id="ops-partners-heading">
            Counsel Signoffs &amp; Partner DPA Register
          </h2>
          {snapshot?.tenant && (
            <div className="banner banner-info">
              <strong>Tenant Domain:</strong> {snapshot.tenant.allowed_domain} |{" "}
              <strong>Public Store Listing:</strong>{" "}
              {snapshot.tenant.public_store_listing_enabled
                ? "Enabled"
                : "Disabled (Pending Trademark Clearance)"}
            </div>
          )}

          {loading ? <ListSkeleton label="Loading approvals" compact /> : !snapshot?.approvals?.length && (
            <EmptyListState message="No counsel signoff records are available." onRetry={() => void loadCompliance()} />
          )}
          {(snapshot?.approvals ?? []).map((a) => (
            <div key={a.approval_id} className="list-item">
              <strong>{a.gate_key}</strong> <StatusBadge status={a.status} />
              <div className="muted">
                Ref: {a.document_ref} | Approver: {a.approver_name}
              </div>
            </div>
          ))}

          <h3>Vendor &amp; Partner DPAs</h3>
          {loading ? <ListSkeleton label="Loading partners" compact /> : !partners?.length && (
            <EmptyListState message="No vendor or partner DPAs are registered." onRetry={() => void loadCompliance()} />
          )}
          {partners.map((p) => {
            const partnerTitle = `${p.partner_name} (${p.kind})`;
            return (
              <EntityActionCard
                key={p.partner_id}
                title={partnerTitle}
                headingLevel="h4"
                disambiguator={
                  (partnerTitleCounts.get(partnerTitle) ?? 0) > 1
                    ? p.partner_id
                    : undefined
                }
                statusPill={{ label: p.status }}
                metadata={
                  <>
                    Region: {p.hosting_region} | DPA:{" "}
                    {p.dpa_document_ref ?? "Pending"} | DPDP Controls Validated:{" "}
                    {p.dpdp_controls_validated ? "Yes" : "No"}
                  </>
                }
                actions={
                  p.status === "APPROVED"
                    ? [
                        {
                          label: "Revoke Partner Immediately",
                          variant: "danger",
                          disabled: isOffline,
                          onClick: (e) =>
                            requestRevokePartner(p, e.currentTarget),
                        },
                      ]
                    : []
                }
              />
            );
          })}

          <h3>Recent Compliance Audit Events ({audit.length})</h3>
          {loading ? <ListSkeleton label="Loading audit" compact /> : !audit?.length && (
            <EmptyListState message="No compliance audit events recorded yet." onRetry={() => void loadCompliance()} />
          )}
          {audit.slice(0, 5).map((evt) => (
            <div key={evt.event_id} className="list-item">
              <strong>{evt.action}</strong> —{" "}
              <StatusBadge status={evt.outcome} />
              <div className="muted">
                Actor: {evt.actor_id} | {evt.reason}
              </div>
            </div>
          ))}
        </section>
      </div>

      <ConfirmActionDialog
        open={pendingConfirmation !== null}
        title={pendingConfirmation?.title ?? ""}
        description={pendingConfirmation?.description ?? ""}
        details={pendingConfirmation?.details}
        confirmLabel={pendingConfirmation?.confirmLabel ?? "Confirm"}
        variant={pendingConfirmation?.variant ?? "danger"}
        pending={isConfirming}
        disabled={isOffline}
        returnFocusTo={pendingConfirmation?.triggerEl ?? null}
        onConfirm={handleConfirmPendingAction}
        onCancel={handleCancelPendingAction}
      />
    </>
  );
}
