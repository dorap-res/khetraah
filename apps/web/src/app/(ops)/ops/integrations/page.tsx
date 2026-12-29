"use client";
import { useState, useEffect } from "react";
import { DownloadSimple, ArrowClockwise } from "@phosphor-icons/react";
import { useLocale } from "@/lib/i18n/LocaleProvider";
import { apiFetch } from "@/lib/api";
import { formatInrFromPaise } from "@/lib/i18n";
import { dateLabel } from "@/lib/crewPlan";

type Connector = {
  path: string;
  method: string;
  id: string;
  enabled: boolean;
  auth: string;
};
type Availability = {
  as_of: string;
  workers_requested: number;
  rows: {
    region: string;
    day: string;
    workers_remaining: number;
    estimated_daily_total_paise: number | null;
  }[];
};

export default function Integrations() {
  const {
    settings,
    settings: { ops },
    locale,
    ui,
    t,
  } = useLocale();
  const [reload, retry] = useState(0);
  const [count, setCount] = useState("1");
  const [data, setData] = useState<{
    feed: Availability;
    connector: Connector;
  }>();
  const [error, setError] = useState(false);
  const workers = Number(count);
  const valid = workers > 0 && workers <= 999 && Number.isInteger(workers);
  useEffect(() => {
    let active = true;
    setData(undefined);
    setError(false);
    if (!valid) return;
    async function load() {
      try {
        const [list, preview] = await Promise.all(
          [
            "/api/v1/integrations",
            `/api/v1/integrations/preview?workers=${workers}`,
          ].map((path) => apiFetch(path, { cache: "no-store" })),
        );
        if (!list.ok || !preview.ok) throw new Error();
        const connector = (await list.json()).capabilities.find(
          (item: Connector) => item.id === "crew.capacity.read",
        );
        const feed = await preview.json();
        if (!connector || !Array.isArray(feed.rows)) throw new Error();
        if (active) setData({ connector, feed });
      } catch {
        if (active) setError(true);
      }
    }
    const timer = window.setTimeout(() => void load(), 180);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [reload, valid, workers]);
  const services = [
    [
      settings.provider === "ollama_local" ? ui.localMode : ops.sarvam,
      settings.enabled,
    ],
    [ui.photos, settings.vision],
    [ops.voice, settings.voice],
    [ops.weather, settings.weather],
  ] as const;
  return (
    <div className="grid connections">
      <section className="card">
        <div className="ticket-line">
          <h2>{ops.capacity}</h2>
          <button
            className="icon"
            aria-label={ui.refresh}
            onClick={() => retry((n) => n + 1)}
          >
            <ArrowClockwise />
          </button>
        </div>
        <p className="muted">{ops.scopeNote}</p>
        <label className="field">
          {ui.crewCount}
          <input
            type="number"
            min="1"
            max="999"
            value={count}
            onChange={(e) => setCount(e.target.value)}
            aria-invalid={!valid}
          />
        </label>
        {!valid ? (
          <p className="field-error">{t.labour.workerLimit(999)}</p>
        ) : error ? (
          <p className="field-error" role="alert">
            {ops.failed}
          </p>
        ) : !data ? (
          <p role="status">{t.dialog.processing}</p>
        ) : (
          <>
            <p className="muted">
              {ops.snapshot} ·{" "}
              {new Date(data.feed.as_of).toLocaleString(locale, {
                timeZone: "Asia/Kolkata",
              })}{" "}
              IST
            </p>
            {data.feed.rows.map((row) => (
              <div className="capacity-row" key={row.day + row.region}>
                <span>
                  {dateLabel(row.day, locale)}
                  <small>{row.region}</small>
                </span>
                <span>
                  {row.workers_remaining} {ui.unallocated}
                </span>
                <strong>
                  {row.estimated_daily_total_paise === null
                    ? ui.tooFew
                    : formatInrFromPaise(
                        row.estimated_daily_total_paise,
                        locale,
                      )}
                </strong>
              </div>
            ))}
            {!data.feed.rows.length && <p>{ui.empty}</p>}
            <a
              className="btn btn-secondary"
              href={`data:application/json;charset=utf-8,${encodeURIComponent(JSON.stringify(data.feed, null, 2))}`}
              download="capacity.json"
            >
              <DownloadSimple />
              {ops.exportFeed}
            </a>
          </>
        )}
      </section>
      <section className="card">
        <h2>{ops.services}</h2>
        <dl>
          {services.map(([label, enabled]) => (
            <div key={label} className="summary-row">
              <dt>{label}</dt>
              <dd>{enabled ? ops.configured : ops.off}</dd>
            </div>
          ))}
        </dl>
        <p className="muted">{ops.serviceHint}</p>
        {data && (
          <>
            <h3>{ops.automation}</h3>
            <p>{data.connector.enabled ? ops.readOnly : ops.feedDisabled}</p>
            <code>
              {data.connector.method} {data.connector.path}?workers={workers}
            </code>
            <p className="muted">
              {ops.header}: {data.connector.auth}
            </p>
            <p>{ops.importFlow}</p>
            <a href="/capacity-flow.json" download className="btn">
              <DownloadSimple />
              {ops.downloadFlow}
            </a>
          </>
        )}
      </section>
    </div>
  );
}
