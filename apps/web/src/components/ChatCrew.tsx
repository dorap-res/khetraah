"use client";
import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowClockwise,
  ArrowRight,
  SpeakerHigh,
  Stop,
  UsersThree,
  WarningCircle,
  WifiSlash,
} from "@phosphor-icons/react";
import { useLocale } from "@/lib/i18n/LocaleProvider";
import { dateLabel, remaining, workDay } from "@/lib/crewPlan";
import { fill, spokenDate } from "@/lib/chatFormat";
import { formatInrFromPaise, formatStatusLabel } from "@/lib/i18n";
import { apiFetch, type CrewProfile } from "@/lib/api";
import { WeatherButton } from "./Weather";
import { crewAttempt, useCrewBooking } from "@/hooks/useCrewBooking";
import { usePilotMutation } from "@/hooks/usePilotMutation";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import type { CrewDraft, CrewReceipt, Message } from "./ChatSession";
import type { Ticket } from "./CrewDesk";
import { ConfirmActionDialog } from "./ConfirmActionDialog";
import {
  inFlight,
  TaskCard,
  useInFlight,
  type StepState,
  type TaskTone,
} from "./chat/TaskCard";

function statusCode(status: string) {
  return status
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, "_");
}
// A request is never a booking: only the crew's recorded acceptance reads as success.
function receiptTone(code: string): TaskTone {
  if (code === "ACCEPTED") return "ok";
  return ["DECLINED", "EXPIRED", "CANCELLED", "CANCELED"].includes(code)
    ? "closed"
    : "warn";
}
function replyStep(code: string): StepState {
  if (code === "ACCEPTED") return "done";
  if (code === "DECLINED" || code === "EXPIRED") return "failed";
  if (code === "CANCELLED" || code === "CANCELED") return "closed";
  return "current";
}

export function Receipt({ item }: { item: NonNullable<Message["receipt"]> }) {
  const { ui, t, locale } = useLocale();
  const code = statusCode(item.status);
  const label = formatStatusLabel(item.status, t);
  const reply = replyStep(code);
  return (
    <TaskCard
      className="action-receipt"
      icon={<UsersThree />}
      title={item.crew || t.labour.receiptLabels.crew}
      status={{ label, tone: receiptTone(code) }}
      aside={
        <span>
          {ui.reference} · {item.id.slice(0, 8)}
        </span>
      }
      steps={[
        { label: ui.stepSent, state: "done" },
        { label: reply === "current" ? ui.stepReply : label, state: reply },
      ]}
      footer={
        <Link href="/work">
          {ui.requests}
          <ArrowRight />
        </Link>
      }
    >
      <div className="cost-line">
        <span>
          {dateLabel(item.day, locale)}
          <small>
            {ui.crewCount}: {item.count}
          </small>
        </span>
        <strong>{formatInrFromPaise(item.total, locale)}</strong>
      </div>
    </TaskCard>
  );
}

const OPEN_REQUEST = new Set(["AWAITING_PROVIDER_ACCEPTANCE", "ACCEPTED"]);

// What the pilot desk actually holds for this crew and date. null: nothing open;
// undefined: we could not check, so an unconfirmed outcome stays unconfirmed.
async function recordedRequest(
  crewId: string,
  day: string,
): Promise<CrewReceipt | null | undefined> {
  try {
    const res = await apiFetch("/api/v1/labour/dispatches", {
      cache: "no-store",
    });
    if (!res.ok) return undefined;
    const items: Ticket[] = await res.json();
    const hit = items.find(
      (item) =>
        item.crew_id === crewId &&
        item.work_date === day &&
        OPEN_REQUEST.has(item.status),
    );
    return hit
      ? {
          id: hit.dispatch_id,
          status: hit.status,
          day: hit.work_date,
          crew: hit.crew_name,
          count: hit.workers_allocated,
          total: hit.total_wage_paise,
          crewId: hit.crew_id,
        }
      : null;
  } catch {
    return undefined;
  }
}

// Tap-to-listen readback of the request before approval (PRD: critical slots read back).
export interface ReadAloud {
  available: boolean;
  playing: boolean;
  loading: boolean;
  toggle: (text: string) => void;
}

export function ChatCrew({
  plan,
  change,
  finish,
  disabled,
  readAloud,
  onBusy,
}: {
  plan: CrewDraft;
  change: (next: CrewDraft) => void;
  finish: (receipt?: Message["receipt"], uncertain?: boolean) => void;
  disabled: boolean;
  readAloud?: ReadAloud;
  // Tells the page while a booking is in flight, so the composer can't change the draft.
  onBusy?: (busy: boolean) => void;
}) {
  const { locale, ui, t, settings, stop } = useLocale();
  const { isBrowserOnline } = useOnlineStatus();
  const offline = !isBrowserOnline;
  const [crews, setCrews] = useState<CrewProfile[]>();
  const [tryAgain, reload] = useState(0);
  const [loadError, setLoadError] = useState("");
  const [error, setError] = useState("");
  const [review, setReview] = useState(false);
  const [share, setShare] = useState(false);
  const [terms, setTerms] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  // A second tap in the same frame must not start a parallel booking with other keys.
  const sending = useRef(false);
  // Answers arrive after the request: patch the newest draft, not the one we started from.
  const latest = useRef(plan);
  latest.current = plan;
  // Another chat, another language or a trip to /work unmounts the card. A late answer must
  // not touch the chat then; the draft keeps its keys and stays unconfirmed.
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const problemId = useId();
  const offlineId = useId();
  const { requestJson, busy } = usePilotMutation();
  // A booking an earlier card started for this draft may still be out.
  const elsewhere = useInFlight(plan.attempt?.dispatch);
  const working = busy || elsewhere;
  useEffect(() => {
    onBusy?.(working);
    return () => onBusy?.(false);
  }, [working, onBusy]);
  const book = useCrewBooking(requestJson);
  // The last submit may have been recorded. The draft keeps this through remounts until a
  // receipt, a refusal or closing the card ends it, and the fields stay as they were sent.
  const uncertain = !!plan.uncertain;
  const locked = disabled || working || uncertain;
  function patch(fields: Partial<CrewDraft>) {
    const next = { ...latest.current, ...fields };
    latest.current = next;
    change(next);
  }
  useEffect(() => {
    let active = true;
    setCrews(undefined);
    setLoadError("");
    setError("");
    async function load() {
      try {
        const res = await apiFetch("/api/v1/labour/crews", {
          cache: "no-store",
        });
        if (!res.ok) throw new Error();
        const items: unknown = await res.json();
        if (active)
          setCrews(Array.isArray(items) ? (items as CrewProfile[]) : []);
      } catch {
        if (active) setLoadError(t.offline.connectionError);
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [tryAgain, t.offline.connectionError]);
  const crew =
    crews?.find((c) => c.crew_id === plan.crewId) ??
    (crews?.length === 1 ? crews[0] : undefined);
  const { count, day } = plan;
  const valid =
    !!crew &&
    !!day &&
    day >= workDay() &&
    day <= workDay(29) &&
    !!count &&
    Number.isInteger(count) &&
    count > 0 &&
    count <= remaining(crew, day);
  const dateProblem = !!day && (day < workDay() || day > workDay(29));
  const problem =
    crew && day && count !== undefined && !valid
      ? dateProblem
        ? ui.crewDateError
        : remaining(crew, day) === 0
          ? ui.tooFew
          : t.labour.workerLimit(remaining(crew, day))
      : "";
  const amount =
    crew && count ? formatInrFromPaise(crew.wage_paise * count, locale) : "";
  const summary =
    valid && crew && count && day
      ? [
          { label: t.labour.receiptLabels.crew, value: crew.crew_name },
          { label: ui.workDate, value: dateLabel(day, locale) },
          { label: ui.crewCount, value: String(count) },
          { label: ui.estimate, value: amount },
        ]
      : [];
  // Read aloud: count, date and amount only. Never the crew's or anyone's name.
  const details =
    valid && count && day
      ? fill(ui.hearTemplate, count, spokenDate(day, locale), amount)
      : "";
  const retry = !!loadError || crews?.length === 0 || !!error;
  // The review readback never outlives the dialog.
  function quiet() {
    if (readAloud?.playing) readAloud.toggle("");
  }
  function closeReview() {
    quiet();
    setReview(false);
  }
  async function approve() {
    if (!valid || !crew || !day || !count || !share || !terms) return;
    if (working || sending.current) return;
    quiet();
    if (offline) {
      setReview(false);
      return;
    }
    sending.current = true;
    setError("");
    const before = latest.current;
    // The first submit and every retry of this request use one pair of keys, kept in the
    // draft so that a remounted card replays them instead of booking twice.
    const attempt = crewAttempt(
      crew,
      day,
      count,
      settings.booking_consent.policy_version,
      before.attempt,
    );
    // Until the API answers, the request may be recorded even if this card goes away.
    patch({ attempt, uncertain: true });
    try {
      const result = await inFlight(attempt.dispatch, () =>
        book(crew, day, count, terms, {
          attempt,
          onAttempt: (next) => {
            if (mounted.current) patch({ attempt: next });
          },
        }),
      );
      if (!mounted.current || !result) return;
      if (result.receipt) {
        const { id, status, count: workers, total } = result.receipt;
        finish({
          id,
          status,
          day,
          crew: crew.crew_name,
          count: workers,
          total,
          crewId: crew.crew_id,
        } satisfies CrewReceipt);
        return;
      }
      // A server error or an incomplete answer: it may be recorded, so it stays unconfirmed.
      if (result.uncertain) {
        patch({ attempt, uncertain: true });
        return;
      }
      // After the server's short replay window, a retry of a request that was in fact
      // recorded is refused as a duplicate. Only the farmer's own requests can tell.
      if (result.refused && before.uncertain) {
        const existing = await recordedRequest(crew.crew_id, day);
        if (!mounted.current) return;
        if (existing) {
          finish(existing);
          return;
        }
        if (existing === undefined) {
          patch({ uncertain: true });
          setError(result.error);
          return;
        }
      }
      // A first submit is refused when the farmer already has an open request with this
      // crew for this date. "Try again" can never succeed then, so say what is on record.
      if (result.refused && !before.uncertain) {
        const existing = await recordedRequest(crew.crew_id, day);
        if (!mounted.current) return;
        if (existing) {
          patch({ uncertain: undefined });
          setError(ui.existing);
          return;
        }
      }
      // A refusal with nothing on record means nothing was recorded. A failed consent sent
      // nothing new, so an earlier unconfirmed submit still counts.
      patch({ uncertain: result.refused ? undefined : before.uncertain });
      setError(result.error);
    } catch {
      // The connection dropped. It may be recorded, so the keys stay for a retry.
      if (mounted.current) patch({ attempt, uncertain: true });
    } finally {
      sending.current = false;
      if (mounted.current) setReview(false);
    }
  }
  function edit(fields: Partial<CrewDraft>) {
    if (!mounted.current) return;
    setError("");
    patch(fields);
  }
  return (
    <TaskCard
      className="chat-plan"
      icon={<UsersThree />}
      title={ui.planCrew}
      // The log would read the whole draft aloud on every edit; its status lines still speak.
      live="off"
      // "Not sent" would be untrue while a submit is out or once it could not be verified.
      status={
        uncertain || working ? undefined : { label: ui.draftPill, tone: "info" }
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
      <div className="plan-fields">
        <label className="field">
          {ui.crewCount}
          <input
            id="chat-plan-count"
            type="number"
            inputMode="numeric"
            min={1}
            disabled={locked}
            aria-invalid={(!!problem && !dateProblem) || undefined}
            aria-describedby={problem && !dateProblem ? problemId : undefined}
            value={count ?? ""}
            onChange={(e) =>
              edit({
                count: e.target.value ? Number(e.target.value) : undefined,
              })
            }
          />
        </label>
        <label className="field">
          {ui.workDate}
          <input
            id="chat-plan-day"
            type="date"
            min={workDay()}
            max={workDay(29)}
            disabled={locked}
            aria-invalid={dateProblem || undefined}
            aria-describedby={problem && dateProblem ? problemId : undefined}
            value={day ?? ""}
            onChange={(e) => edit({ day: e.target.value || undefined })}
          />
        </label>
      </div>
      <WeatherButton
        day={day}
        crew={crew}
        workers={count}
        apply={(next) => edit({ day: next })}
        disabled={locked}
      />
      {!crews && !loadError && (
        <p role="status" className="task-note">
          {ui.checking}
        </p>
      )}
      {crews?.length === 0 && (
        <p className="task-note">{t.labour.noCrewsEmpty}</p>
      )}
      {crews && crews.length > 1 && (
        <label className="field">
          {ui.crew}
          <select
            value={plan.crewId ?? ""}
            disabled={locked}
            onChange={(e) => edit({ crewId: e.target.value || undefined })}
          >
            <option value="">{ui.crew}</option>
            {crews.map((c) => (
              <option key={c.crew_id} value={c.crew_id}>
                {c.crew_name} · {formatInrFromPaise(c.wage_paise, locale)}
              </option>
            ))}
          </select>
        </label>
      )}
      {crew && day && count !== undefined && (
        <>
          <div className="cost-line">
            <span>
              {crew.crew_name}
              <small>
                {count} × {formatInrFromPaise(crew.wage_paise, locale)}
              </small>
            </span>
            <strong>{amount}</strong>
          </div>
          <p className="task-note">
            {ui.capacity}: {remaining(crew, day)} / {crew.capacity} ·{" "}
            {ui.ratesNote}
          </p>
          {problem && (
            <p id={problemId} role="status" className="field-error">
              {problem}
            </p>
          )}
        </>
      )}
      {loadError && (
        <div role="status" className="task-alert" data-tone="error">
          <WarningCircle aria-hidden="true" />
          <span>{loadError}</span>
        </div>
      )}
      {uncertain && !working && (
        <div role="status" className="task-alert" data-tone="warn">
          <WarningCircle aria-hidden="true" />
          <span>
            {ui.checkBeforeRetry} <Link href="/work">{ui.requests}</Link>
          </span>
        </div>
      )}
      {error && (
        <div role="status" className="task-alert" data-tone="error">
          <WarningCircle aria-hidden="true" />
          <span>
            {error} <Link href="/work">{ui.requests}</Link>
          </span>
        </div>
      )}
      {offline && (
        <p id={offlineId} className="task-alert" data-tone="warn">
          <WifiSlash aria-hidden="true" />
          <span>{t.offline.draftNotSent}</span>
        </p>
      )}
      {(retry || valid) && (
        <div className="btn-row">
          {retry && (
            <button
              type="button"
              className="btn btn-secondary"
              disabled={working || disabled}
              onClick={() => reload((n) => n + 1)}
            >
              <ArrowClockwise />
              {t.offline.retryButton}
            </button>
          )}
          {valid && (
            // While unconfirmed this reviews the same request again, with the same keys.
            <button
              type="button"
              className="btn"
              ref={trigger}
              disabled={
                disabled ||
                working ||
                offline ||
                !settings.booking_consent.policy_version
              }
              aria-describedby={offline ? offlineId : undefined}
              onClick={() => {
                setShare(false);
                setTerms(false);
                setReview(true);
              }}
            >
              {ui.reviewCrew}
              <ArrowRight />
            </button>
          )}
        </div>
      )}
      <ConfirmActionDialog
        open={review}
        title={ui.reviewCrew}
        description={ui.deskNotice}
        details={summary}
        confirmLabel={ui.submitCrew}
        cancelLabel={t.dialog.cancel}
        variant="primary"
        pending={working}
        disabled={!share || !terms || !valid || offline}
        returnFocusTo={trigger.current}
        onCancel={closeReview}
        onConfirm={approve}
      >
        {readAloud?.available && details && (
          <button
            type="button"
            className="btn btn-secondary hear-details"
            aria-pressed={readAloud.playing}
            disabled={working}
            onClick={() => readAloud.toggle(details)}
          >
            {readAloud.playing ? <Stop /> : <SpeakerHigh />}
            {readAloud.playing
              ? readAloud.loading
                ? t.dialog.processing
                : stop
              : ui.hearDetails}
          </button>
        )}
        <label className="checkbox-row">
          <input
            type="checkbox"
            disabled={working}
            checked={share}
            onChange={(e) => setShare(e.target.checked)}
          />
          {t.labour.dpdpCheckbox}
        </label>
        <label className="checkbox-row">
          <input
            type="checkbox"
            disabled={working}
            checked={terms}
            onChange={(e) => setTerms(e.target.checked)}
          />
          {crew &&
            t.labour.labourCheckboxWithWage(
              formatInrFromPaise(crew.wage_paise, locale),
            )}
        </label>
      </ConfirmActionDialog>
      {working && (
        <p role="status" className="task-note">
          {ui.saving}
        </p>
      )}
    </TaskCard>
  );
}
