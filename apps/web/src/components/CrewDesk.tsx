"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowClockwise, CalendarBlank } from "@phosphor-icons/react";
import { apiFetch } from "@/lib/api";
import { dateLabel } from "@/lib/crewPlan";
import { formatInrFromPaise, formatStatusLabel } from "@/lib/i18n";
import { useLocale } from "@/lib/i18n/LocaleProvider";
import { usePilotMutation } from "@/hooks/usePilotMutation";
import { ConfirmActionDialog } from "./ConfirmActionDialog";

export interface Ticket {
  dispatch_id: string;
  farmer_id: string;
  crew_id: string;
  crew_name: string;
  work_date: string;
  workers_allocated: number;
  total_wage_paise: number;
  status: string;
}
const pending = "AWAITING_PROVIDER_ACCEPTANCE";
export function useCrewDesk(ops = false) {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const version = useRef(0);
  const refresh = useCallback(async () => {
    const id = ++version.current;
    setLoading(true);
    try {
      const result = await apiFetch(
        ops ? "/api/v1/ops/crew-requests" : "/api/v1/labour/dispatches",
        { cache: "no-store" },
      );
      if (!result.ok) throw new Error();
      const items = await result.json();
      if (version.current === id) {
        setTickets(items);
        setFailed(false);
      }
    } catch {
      if (version.current === id) setFailed(true);
    } finally {
      if (version.current === id) setLoading(false);
    }
  }, [ops]);
  useEffect(() => {
    void refresh();
    const onFocus = () => void refresh();
    window.addEventListener("focus", onFocus);
    return () => {
      window.removeEventListener("focus", onFocus);
    };
  }, [refresh]);
  return { tickets, failed, loading, refresh };
}
interface Change {
  ticket: Ticket;
  decision: "ACCEPTED" | "DECLINED" | "CANCELLED";
  trigger: HTMLElement;
}
export function CrewDesk({
  desk,
  operations = false,
  onReplan,
  onRefresh,
}: {
  desk: ReturnType<typeof useCrewDesk>;
  operations?: boolean;
  onReplan?: (ticket: Ticket) => void;
  onRefresh?: () => void;
}) {
  const {
    ui,
    t,
    locale,
    settings: { ops },
  } = useLocale();
  const { tickets, loading, failed, refresh } = desk;
  const { requestJson, busy } = usePilotMutation();
  const [change, setChange] = useState<Change>();
  const [refs, setRefs] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const labels = {
    ACCEPTED: ops.acceptCrew,
    DECLINED: ops.declineCrew,
    CANCELLED: ui.cancelCrew,
  };
  function summary(ticket: Ticket) {
    return `${ticket.crew_name} · ${dateLabel(ticket.work_date, locale)} · ${ui.crewCount}: ${ticket.workers_allocated} · ${formatInrFromPaise(ticket.total_wage_paise, locale)}`;
  }
  async function submit() {
    if (!change || busy) return;
    const id = change.ticket.dispatch_id;
    setNotice("");
    setError("");
    try {
      const result = await requestJson(
        operations
          ? `/api/v1/ops/crew-requests/${id}/reply`
          : `/api/v1/labour/dispatches/${id}/cancel`,
        operations
          ? { reference: refs[id].trim(), decision: change.decision }
          : {},
      );
      if (!result.ok) throw new Error();
      if (operations) setNotice(ops.replySaved);
    } catch {
      setError(operations ? ops.deskError : ui.queueError);
    } finally {
      setChange(undefined);
      void refresh();
      onRefresh?.();
    }
  }
  return (
    <section
      className="crew-desk"
      aria-label={operations ? ops.queue : ui.requests}
    >
      <div className="desk-header">
        <h2>{operations ? ops.queue : ui.requests}</h2>
        <button
          className="icon"
          type="button"
          aria-label={ui.refresh}
          title={ui.refresh}
          disabled={loading || busy}
          onClick={() => {
            setError("");
            void refresh();
            onRefresh?.();
          }}
        >
          <ArrowClockwise />
        </button>
      </div>
      {(error || failed) && (
        <p role="alert" className="field-error">
          {error || ui.queueError}
        </p>
      )}
      {notice && <p role="status">{notice}</p>}
      {!failed && !loading && !tickets.length && (
        <p className="muted">{operations ? ops.deskEmpty : ui.noRequests}</p>
      )}
      {tickets.map((ticket) => {
        const id = ticket.dispatch_id;
        const open = ticket.status === pending;
        return (
          <article className="ticket" key={id} data-testid="crew-ticket">
            <div className="ticket-line">
              <span>
                <CalendarBlank />
                {dateLabel(ticket.work_date, locale)}
              </span>
              <strong className="ticket-status" data-state={ticket.status}>
                {formatStatusLabel(ticket.status, t)}
              </strong>
            </div>
            <h3>{ticket.crew_name}</h3>
            <div className="ticket-line">
              <span>
                {ui.crewCount}: {ticket.workers_allocated}
              </span>
              <strong>
                {formatInrFromPaise(ticket.total_wage_paise, locale)}
              </strong>
            </div>
            <p className="muted">
              {ui.reference} · {id.slice(0, 8)}
              {operations && ` · ${ops.requester}: ${ticket.farmer_id}`}
            </p>
            {operations ? (
              <>
                <label className="field">
                  {ops.replyRef}
                  <input
                    maxLength={80}
                    value={refs[id] ?? ""}
                    onChange={(e) => setRefs({ ...refs, [id]: e.target.value })}
                  />
                </label>
                <div className="btn-row">
                  {(["ACCEPTED", "DECLINED"] as const).map((decision) => (
                    <button
                      key={decision}
                      className={
                        decision === "ACCEPTED" ? "btn" : "btn btn-secondary"
                      }
                      disabled={busy || failed || !refs[id]?.trim()}
                      onClick={(e) =>
                        setChange({
                          ticket,
                          decision,
                          trigger: e.currentTarget,
                        })
                      }
                    >
                      {labels[decision]}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <>
                <p className="muted">
                  {open
                    ? ui.deskNotice
                    : ticket.status === "ACCEPTED"
                      ? ui.acceptedNote
                      : ui.changeDay}
                </p>
                {open ? (
                  <button
                    className="btn btn-secondary"
                    disabled={busy || failed}
                    onClick={(e) =>
                      setChange({
                        ticket,
                        decision: "CANCELLED",
                        trigger: e.currentTarget,
                      })
                    }
                  >
                    {ui.cancelCrew}
                  </button>
                ) : (
                  ticket.status !== "ACCEPTED" && (
                    <button
                      className="btn btn-secondary"
                      onClick={() => onReplan?.(ticket)}
                    >
                      {ui.replan}
                    </button>
                  )
                )}
              </>
            )}
          </article>
        );
      })}
      <ConfirmActionDialog
        open={!!change}
        title={change ? labels[change.decision] : ""}
        description={operations ? ops.verifyReply : ui.cancelNote}
        details={
          change
            ? [
                { label: ui.reference, value: summary(change.ticket) },
                ...(operations
                  ? [
                      {
                        label: ops.replyRef,
                        value: refs[change.ticket.dispatch_id],
                      },
                    ]
                  : []),
              ]
            : []
        }
        confirmLabel={change ? labels[change.decision] : ""}
        cancelLabel={t.dialog.cancel}
        pending={busy}
        variant={change?.decision === "ACCEPTED" ? "primary" : "danger"}
        returnFocusTo={change?.trigger}
        onCancel={() => setChange(undefined)}
        onConfirm={submit}
      />
    </section>
  );
}
