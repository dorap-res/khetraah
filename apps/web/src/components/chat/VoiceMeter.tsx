"use client";
import { useEffect, useRef, useState } from "react";
import type { LevelSource } from "@/lib/i18n/accessibility";
import { useLocale } from "@/lib/i18n/LocaleProvider";

// Centre bars move most, like a voice.
const BARS = [0.55, 0.8, 1, 0.8, 0.55];
// The countdown shows for the last seconds before the recording stops by itself.
const COUNTDOWN = 10;

// A decibel scale: soft speech still moves the bars, loud speech fills them.
function shown(level: number) {
  const db = 20 * Math.log10(Math.max(level, 0.0001));
  return Math.min(1, Math.max(0, (db + 52) / 40));
}

// Purely visual (aria-hidden): the mic button and the status line carry the meaning.
// Bars are written straight to the DOM each frame, so React never re-renders per frame.
export function VoiceMeter({
  source,
  deadline,
}: {
  source: LevelSource | null;
  deadline: number | null;
}) {
  const { ui } = useLocale();
  const bars = useRef<(HTMLSpanElement | null)[]>([]);
  const [left, setLeft] = useState<number | null>(null);

  useEffect(() => {
    if (!source) return;
    const calm =
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const written = BARS.map(() => -1);
    let frame = 0;
    const draw = (now: number) => {
      let level = 0;
      try {
        level = shown(source.level());
      } catch {
        level = 0;
      }
      BARS.forEach((weight, i) => {
        const bar = bars.current[i];
        if (!bar) return;
        // A slight drift per bar keeps them from moving in lockstep.
        const drift = calm ? 1 : 0.82 + 0.18 * Math.sin(now / 140 + i * 1.7);
        const value = Math.round(Math.min(1, level * weight * drift) * 100) / 100;
        if (value === written[i]) return;
        written[i] = value;
        bar.style.setProperty("--level", String(value));
      });
      frame = window.requestAnimationFrame(draw);
    };
    frame = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(frame);
  }, [source]);

  useEffect(() => {
    if (deadline === null) {
      setLeft(null);
      return;
    }
    const tick = () => {
      const ms = deadline - performance.now();
      const seconds = Math.ceil(ms / 1000);
      setLeft(ms > 0 && seconds <= COUNTDOWN ? seconds : null);
    };
    tick();
    const timer = window.setInterval(tick, 250);
    return () => window.clearInterval(timer);
  }, [deadline]);

  if (!source && left === null) return null;
  return (
    <span className="voice-meter" aria-hidden="true">
      {source && (
        <span className="voice-bars">
          {BARS.map((_, i) => (
            <span
              key={i}
              className="voice-bar"
              ref={(node) => {
                bars.current[i] = node;
              }}
            />
          ))}
        </span>
      )}
      {left !== null && (
        <span className="voice-left">
          {`${left} ${ui.secondsLeft ?? ""}`.trim()}
        </span>
      )}
    </span>
  );
}
