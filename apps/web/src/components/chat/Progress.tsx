"use client";
import { useEffect, useMemo, useState } from "react";
import { useLocale } from "@/lib/i18n/LocaleProvider";

// Seconds before the elapsed time and then the hint appear.
const SHOW_TIME = 2;
const SHOW_HINT = 15;

function secondsFormat(locale: string) {
  try {
    return new Intl.NumberFormat(locale, {
      style: "unit",
      unit: "second",
      unitDisplay: "narrow",
    });
  } catch {
    // Older engines without unit formatting still get localized digits.
    return new Intl.NumberFormat(locale);
  }
}

// One status row while KhetRaah works. Screen readers hear the label each time it
// changes. The clock and the upload bar are visual only, so nothing ticks aloud. The
// hint is not announced when it appears, but stays readable, for example in browse mode.
export function Progress({
  label,
  startedAt,
  percent,
  hint,
}: {
  label: string;
  // A performance.now() reading. A Date.now() value also works.
  startedAt: number;
  // Upload share from 0 to 1. Leave undefined when there is nothing to measure.
  percent?: number;
  hint?: string;
}) {
  const { locale } = useLocale();
  const [elapsed, setElapsed] = useState(0);
  useEffect(() => {
    const clock = startedAt > 1e12 ? Date.now : () => performance.now();
    // Without a start time, count from when the row appeared.
    const from = startedAt > 0 ? startedAt : clock();
    const tick = () =>
      setElapsed(Math.max(0, Math.floor((clock() - from) / 1000)));
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [startedAt]);
  const format = useMemo(
    () => ({
      seconds: secondsFormat(locale),
      percent: new Intl.NumberFormat(locale, {
        style: "percent",
        maximumFractionDigits: 0,
      }),
    }),
    [locale],
  );
  const share =
    percent === undefined || !Number.isFinite(percent)
      ? undefined
      : Math.min(1, Math.max(0, percent));
  const timed = elapsed >= SHOW_TIME;
  return (
    <div className="byline progress" role="status">
      <span className="field-mark" aria-hidden="true" />
      <span className="progress-body">
        <span className="progress-label">{label}</span>
        {(share !== undefined || timed) && (
          <span className="progress-meta" aria-hidden="true">
            {share !== undefined && (
              <>
                <span className="progress-bar">
                  <span style={{ width: `${share * 100}%` }} />
                </span>
                <span>{format.percent.format(share)}</span>
              </>
            )}
            {timed && <span>{format.seconds.format(elapsed)}</span>}
          </span>
        )}
        {hint && elapsed >= SHOW_HINT && (
          <span className="progress-hint" aria-live="off">
            {hint}
          </span>
        )}
      </span>
    </div>
  );
}
