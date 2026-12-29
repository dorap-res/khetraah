"use client";
import { useEffect, useState } from "react";

// Tap-to-listen with the device's own speech engine, used only when hosted voice is off.
// Only on-device voices (localService) for the same language, so Hindi or Marathi is never
// read with an English voice. Browser speech recognition is never used.

const NONE: SpeechSynthesisVoice[] = [];
// Some engines stop long utterances part way, so answers are spoken in short pieces.
const CHUNK = 200;

function tag(lang: string) {
  return (lang ?? "").trim().replace(/_/g, "-").toLowerCase();
}

function language(lang: string) {
  return tag(lang).split("-")[0];
}

export function deviceSpeechSupported(): boolean {
  return (
    typeof window !== "undefined" &&
    "speechSynthesis" in window &&
    typeof window.SpeechSynthesisUtterance === "function"
  );
}

// Exact language and region first (en_IN matches en-IN), then the same language.
export function pickDeviceVoice(
  locale: string,
  voices: SpeechSynthesisVoice[],
): SpeechSynthesisVoice | undefined {
  const wanted = tag(locale);
  const primary = language(locale);
  if (!primary) return undefined;
  const local = voices.filter(
    (voice) => voice.localService === true && language(voice.lang) === primary,
  );
  const exact = local.filter((voice) => tag(voice.lang) === wanted);
  return (
    exact.find((voice) => voice.default) ??
    exact[0] ??
    local.find((voice) => voice.default) ??
    local[0]
  );
}

function sameVoices(
  a: readonly SpeechSynthesisVoice[],
  b: readonly SpeechSynthesisVoice[],
) {
  return (
    a.length === b.length &&
    a.every((voice, i) => {
      const other = b[i];
      return (
        voice === other ||
        (voice.voiceURI === other.voiceURI &&
          voice.lang === other.lang &&
          voice.localService === other.localService)
      );
    })
  );
}

// The list is often empty until `voiceschanged`, so it is read again when it changes.
// `enabled = false` never touches the speech engine.
export function useDeviceVoices(enabled = true): SpeechSynthesisVoice[] {
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(NONE);
  useEffect(() => {
    if (!enabled || !deviceSpeechSupported()) return;
    const synth = window.speechSynthesis;
    const load = () => {
      let next: SpeechSynthesisVoice[];
      try {
        next = Array.from(synth.getVoices() ?? NONE);
      } catch {
        next = NONE;
      }
      setVoices((prior) => (sameVoices(prior, next) ? prior : next));
    };
    load();
    // Some engines fill the list late without announcing it.
    const late = window.setTimeout(load, 1000);
    const events = typeof synth.addEventListener === "function";
    if (events) synth.addEventListener("voiceschanged", load);
    else synth.onvoiceschanged = load;
    return () => {
      window.clearTimeout(late);
      if (events) synth.removeEventListener("voiceschanged", load);
      else if (synth.onvoiceschanged === load) synth.onvoiceschanged = null;
    };
  }, [enabled]);
  return enabled ? voices : NONE;
}

// Sentences first, then clause or word boundaries, so no piece is longer than `max`.
// A full stop inside a number ("2.5") is not a sentence end.
export function speechChunks(text: string, max = CHUNK): string[] {
  const limit = Math.max(40, max);
  const sentences = text
    .replace(/([.!?।॥…]+["'”’)\]]*)\s+/gu, "$1\n")
    .split(/\n+/)
    .map((line) =>
      line
        .replace(/^[\s\-*•·]+/u, "")
        .replace(/\s+/g, " ")
        .trim(),
    )
    .filter(Boolean);
  const chunks: string[] = [];
  for (let rest of sentences) {
    while (rest.length > limit) {
      const head = rest.slice(0, limit + 1);
      const clause = Math.max(
        head.lastIndexOf(", "),
        head.lastIndexOf("; "),
        head.lastIndexOf(": "),
      );
      const space = head.lastIndexOf(" ");
      const cut =
        clause > limit / 2 ? clause + 1 : space > 0 ? space : limit;
      chunks.push(rest.slice(0, cut).trim());
      rest = rest.slice(cut).trim();
    }
    if (rest) chunks.push(rest);
  }
  return chunks;
}

// Queues one answer as short utterances with the chosen voice. `onEnd` runs once after the
// last piece; `onError` once on a failure. The returned function cancels the speech engine
// and drops the queued pieces; after it, neither handler runs.
export function speakOnDevice(
  text: string,
  voice: SpeechSynthesisVoice,
  handlers: { onEnd: () => void; onError: () => void },
): () => void {
  const synth = window.speechSynthesis;
  const lang = (voice.lang ?? "").trim().replace(/_/g, "-");
  // Held here until the end: some engines drop the events of collected utterances.
  const queue = speechChunks(text).map((chunk) => {
    const utterance = new SpeechSynthesisUtterance(chunk);
    utterance.voice = voice;
    if (lang) utterance.lang = lang;
    return utterance;
  });
  let settled = false;
  let cancelled = false;
  // One timer at a time: a deferred settle or the end-of-speech watchdog.
  let timer: number | undefined;
  let idle = 0;
  const clear = () => {
    window.clearTimeout(timer);
    window.clearInterval(timer);
  };
  const settle = (ok: boolean) => {
    if (settled) return;
    settled = true;
    clear();
    queue.length = 0;
    if (ok) handlers.onEnd();
    else handlers.onError();
  };
  const last = queue.length - 1;
  queue.forEach((utterance, i) => {
    utterance.onend = () => {
      if (i === last) settle(true);
    };
    // Interruptions (another app taking the speaker) end quietly; anything else is a failure.
    utterance.onerror = (event) =>
      settle(event.error === "interrupted" || event.error === "canceled");
  });
  if (!queue.length) {
    // Handlers never run synchronously, so callers can record the playback first.
    timer = window.setTimeout(() => settle(true), 0);
  } else {
    try {
      // Speak inside the tap itself: iOS only starts speech from a user gesture.
      if (synth.speaking || synth.pending) synth.cancel();
      queue.forEach((utterance) => synth.speak(utterance));
      if (synth.paused) synth.resume();
      // A safety net for engines that never report the end.
      timer = window.setInterval(() => {
        if (synth.speaking || synth.pending) idle = 0;
        else if (++idle >= 3) settle(true);
      }, 1000);
    } catch {
      timer = window.setTimeout(() => settle(false), 0);
    }
  }
  return () => {
    if (cancelled) return;
    cancelled = true;
    settled = true;
    clear();
    queue.length = 0;
    try {
      synth.cancel();
    } catch {
      /* The engine is already gone. */
    }
  };
}
