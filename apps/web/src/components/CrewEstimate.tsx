"use client";
import { useState } from "react";
import type { CrewProfile } from "@/lib/api";
import { useLocale } from "@/lib/i18n/LocaleProvider";
import { formatInrFromPaise } from "@/lib/i18n";
import { workDay, dateLabel, remaining } from "@/lib/crewPlan";

interface Props {
  crew: CrewProfile;
  day: string;
  count: number;
  onDay: (day: string) => void;
  onCount: (workers: number) => void;
}
export function CrewEstimate({ crew, day, count, onDay, onCount }: Props) {
  const { ui, locale } = useLocale();
  const [budget, setBudget] = useState("");
  const money = (paise: number) => formatInrFromPaise(paise, locale);
  const open = remaining(crew, day);
  const total = count * crew.wage_paise;
  const limit = budget === "" ? null : Math.round(Number(budget) * 100);
  const fits =
    limit === null ? 0 : Math.min(open, Math.floor(limit / crew.wage_paise));
  let next = "";
  if (open < count && count <= crew.capacity) {
    for (let i = 1; i < 30; i++) {
      const candidate = workDay(i);
      if (candidate > day && remaining(crew, candidate) >= count) {
        next = candidate;
        break;
      }
    }
  }
  return (
    <section className="crew-estimate" aria-label={ui.estimate}>
      <div className="ticket-line">
        <strong>{crew.crew_name}</strong>
        <span>{crew.region}</span>
      </div>
      <div className="cost-line">
        <span>
          {ui.estimate}
          <small>
            {count} × {money(crew.wage_paise)}
          </small>
        </span>
        <strong>{money(total)}</strong>
      </div>
      <div className="ticket-line">
        <span>{ui.floor}</span>
        <span>{money(crew.statutory_min_wage_paise)}</span>
      </div>
      <div className="ticket-line">
        <span>{ui.capacity}</span>
        <span>
          {open} / {crew.capacity}
        </span>
      </div>
      {open < count && (
        <div className="capacity-warning">
          <p>{ui.tooFew}</p>
          {next && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => onDay(next)}
            >
              {ui.nextDate} · {dateLabel(next, locale)}
            </button>
          )}
        </div>
      )}
      <label className="field">
        {ui.budget}
        <input
          type="number"
          min={0}
          step="0.01"
          inputMode="decimal"
          value={budget}
          onChange={(e) => setBudget(e.target.value)}
        />
      </label>
      {limit !== null && limit >= 0 && (
        <div className="budget-difference" aria-live="polite">
          <div className="ticket-line">
            <span>{limit < total ? ui.over : ui.left}</span>
            <strong>{money(Math.abs(limit - total))}</strong>
          </div>
          {fits < count && (
            <div className="ticket-line">
              <span>
                {ui.fits}: {fits}
              </span>
              {fits > 0 && (
                <button
                  className="btn btn-secondary"
                  type="button"
                  onClick={() => onCount(fits)}
                >
                  {ui.changeCount}
                </button>
              )}
            </div>
          )}
        </div>
      )}
      <p className="muted">{ui.ratesNote}</p>
    </section>
  );
}
