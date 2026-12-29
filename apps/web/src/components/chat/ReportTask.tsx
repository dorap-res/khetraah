"use client";
import { useEffect, useId, useRef, useState } from "react";
import {
  ArrowClockwise,
  ArrowRight,
  Flag,
  ShieldCheckered,
  WarningCircle,
  WifiSlash,
} from "@phosphor-icons/react";
import { useLocale } from "@/lib/i18n/LocaleProvider";
import { formatStatusLabel } from "@/lib/i18n";
import { generateIdempotencyKey } from "@/lib/apiClient";
import { usePilotMutation } from "@/hooks/usePilotMutation";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { ConfirmActionDialog } from "@/components/ConfirmActionDialog";
import type { ReportDraft, ReportReceipt } from "@/components/ChatSession";
import { inFlight, TaskCard, useInFlight } from "./TaskCard";

const LIMIT = 1000;
type Grievance = {
  grievance_id?: unknown;
  status?: unknown;
  anti_retaliation_protected?: unknown;
};

// A report goes to the cooperative only after review. Its text never becomes model history.
export function ReportTask({
  draft,
  change,
  finish,
  disabled,
  onBusy,
}: {
  draft: ReportDraft;
  change: (next: ReportDraft) => void;
  finish: (receipt?: ReportReceipt, uncertain?: boolean) => void;
  disabled: boolean;
  // Tells the page while a submit is in flight, so the composer can't change the draft.
  onBusy?: (busy: boolean) => void;
}) {
  const { ui, t, settings } = useLocale();
  const { requestJson, busy } = usePilotMutation();
  // A submit an earlier card started for this draft may still be out.
  const elsewhere = useInFlight(draft.attempt);
  const working = busy || elsewhere;
  useEffect(() => {
    onBusy?.(working);
    return () => onBusy?.(false);
  }, [working, onBusy]);
  const { isBrowserOnline } = useOnlineStatus();
  const offline = !isBrowserOnline;
  const [review, setReview] = useState(false);
  const [error, setError] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  // A second tap in the same frame must not start a parallel submit with another key.
  const sending = useRef(false);
  // Answers arrive after the request: patch the newest draft, not the one we started from.
  const latest = useRef(draft);
  latest.current = draft;
  // Another chat, another language or a trip to /work unmounts the card. A late answer must
  // not touch the chat then; the draft keeps its key and stays unconfirmed.
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  function patch(fields: Partial<ReportDraft>) {
    const next = { ...latest.current, ...fields };
    latest.current = next;
    change(next);
  }
  const errorId = useId();
  const offlineId = useId();
  const summary = draft.summary.trim();
  const uncertain = !!draft.uncertain;
  const missing = error === t.labour.grievanceRequired;

  function startReview() {
    if (!summary) {
      setError(t.labour.grievanceRequired);
      field.current?.focus();
      return;
    }
    setError("");
    setReview(true);
  }
  // The first submit and every retry use one key, kept in the draft so that a remount
  // (another chat, another language) can never record the same report twice.
  async function submit() {
    if (!summary || working || sending.current) return;
    if (offline) {
      setReview(false);
      return;
    }
    sending.current = true;
    setError("");
    const sent = summary;
    const crewId = latest.current.crewId ?? null;
    const attempt = latest.current.attempt ?? generateIdempotencyKey();
    // Until the API answers, the report may be recorded even if this card goes away.
    patch({ summary: sent, attempt, uncertain: true });
    try {
      const result = await inFlight(attempt, () =>
        requestJson<Grievance>(
          "/api/v1/labour/grievances",
          { reporter_role: "FARMER", crew_id: crewId, summary: sent },
          { retryKey: attempt },
        ),
      );
      if (!mounted.current || !result) return;
      if (result.status === 401) {
        window.location.replace("/start?reason=auth_required");
        return;
      }
      const data = result.ok ? result.data : null;
      if (
        typeof data?.grievance_id === "string" &&
        data.grievance_id &&
        typeof data.status === "string" &&
        data.status &&
        data.anti_retaliation_protected === true
      ) {
        finish({
          id: data.grievance_id,
          status: data.status,
          summary: sent,
          protected: true,
        });
        return;
      }
      if (!result.ok && result.status < 500) {
        // Refused, so nothing was recorded. The text stays editable and a new key is used.
        patch({ attempt: undefined, uncertain: undefined });
        setError(t.labour.grievanceFailed);
        return;
      }
      // A server error, or a success without the protection flag: we cannot confirm it.
      patch({ summary: sent, attempt, uncertain: true });
    } catch {
      // The connection dropped. It may have been recorded, so the retry reuses the key.
      if (mounted.current) patch({ summary: sent, attempt, uncertain: true });
    } finally {
      sending.current = false;
      if (mounted.current) setReview(false);
    }
  }
  return (
    <TaskCard
      className="chat-report"
      icon={<Flag />}
      title={t.labour.grievanceCardTitle}
      // The log would read the whole draft aloud; its own status lines still speak.
      live="off"
      // "Not sent" would be untrue while a submit is out or once it could not be confirmed.
      status={
        uncertain || working
          ? undefined
          : { label: ui.draftPill, tone: "info" }
      }
      aside={
        <button
          type="button"
          disabled={working || disabled}
          onClick={() => finish(undefined, uncertain)}
        >
          {t.dialog.cancel}
        </button>
      }
    >
      <p className="task-note">{t.labour.grievanceCardDesc}</p>
      <p className="task-urgent">
        <WarningCircle aria-hidden="true" />
        <span>{ui.reportUrgent}</span>
      </p>
      <label className="field">
        {t.labour.grievanceLabel}
        <textarea
          id="chat-report-summary"
          ref={field}
          rows={4}
          maxLength={LIMIT}
          readOnly={uncertain || working || disabled}
          aria-invalid={missing || undefined}
          aria-describedby={missing ? errorId : undefined}
          value={draft.summary}
          onChange={(e) => {
            if (!mounted.current) return;
            setError("");
            patch({ summary: e.target.value });
          }}
        />
      </label>
      {draft.summary.length > LIMIT * 0.8 && (
        <p className="task-count" aria-hidden="true">
          {draft.summary.length} / {LIMIT}
        </p>
      )}
      {settings.voice && <p className="task-note">{ui.reportVoiceNote}</p>}
      {uncertain && !working && (
        <div role="status" className="task-alert" data-tone="warn">
          <WarningCircle aria-hidden="true" />
          <span>{ui.reportUncertain}</span>
        </div>
      )}
      {error && (
        <div
          id={errorId}
          role="status"
          className="task-alert"
          data-tone="error"
        >
          <WarningCircle aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}
      {offline && (
        <p id={offlineId} className="task-alert" data-tone="warn">
          <WifiSlash aria-hidden="true" />
          <span>{t.offline.draftNotSent}</span>
        </p>
      )}
      <div className="btn-row">
        {uncertain ? (
          // The same reviewed text and key go again; nothing new needs approval.
          <button
            ref={trigger}
            type="button"
            className="btn"
            disabled={working || disabled || offline}
            aria-describedby={offline ? offlineId : undefined}
            onClick={() => void submit()}
          >
            <ArrowClockwise />
            {t.offline.retryButton}
          </button>
        ) : (
          <button
            ref={trigger}
            type="button"
            className="btn"
            disabled={working || disabled || offline}
            aria-describedby={offline ? offlineId : undefined}
            onClick={startReview}
          >
            {ui.reviewReport}
            <ArrowRight />
          </button>
        )}
      </div>
      <ConfirmActionDialog
        open={review}
        title={ui.reviewReport}
        description={t.labour.grievanceCardDesc}
        details={[
          { label: t.labour.grievanceLabel, value: summary },
          {
            label: t.labour.receiptLabels.protection,
            value: t.labour.receiptLabels.protectionValue,
          },
        ]}
        confirmLabel={ui.submitReport}
        cancelLabel={t.dialog.cancel}
        variant="primary"
        pending={working}
        disabled={!summary || offline}
        returnFocusTo={trigger.current}
        onCancel={() => setReview(false)}
        onConfirm={submit}
      />
      {working && (
        <p role="status" className="task-note">
          {ui.reportSaving}
        </p>
      )}
    </TaskCard>
  );
}

export function ReportReceiptCard({ item }: { item: ReportReceipt }) {
  const { t } = useLocale();
  // The API answers OPEN for a protected report, which has no farmer label of its own.
  const code = item.status.trim().toUpperCase();
  const label = formatStatusLabel(
    code === "OPEN" && item.protected ? "OPEN_ANTI_RETALIATION" : item.status,
    t,
  );
  const [first = "", ...rest] = item.summary.trim().split(/\r?\n/);
  const more = rest.join("\n").trim();
  return (
    <TaskCard
      className="action-receipt report-receipt"
      icon={<Flag />}
      title={t.labour.grievanceReceiptTitle}
      status={{ label, tone: "warn" }}
      aside={
        <span>
          {t.labour.receiptLabels.grievanceRef} · {item.id.slice(0, 8)}
        </span>
      }
    >
      <p className="task-protect">
        <ShieldCheckered aria-hidden="true" />
        <span>{t.labour.receiptLabels.protectionValue}</span>
      </p>
      {/* A shared phone shows only the first line until the farmer opens it. */}
      {more || first.length > 60 ? (
        <details className="report-summary">
          <summary>{first}</summary>
          {more && <p>{more}</p>}
        </details>
      ) : (
        <p className="report-summary">{first}</p>
      )}
    </TaskCard>
  );
}
