import { useEffect, useRef, useState } from "react";
import { apiFetch, withDeadline } from "@/lib/api";
import type { SupportedLocale } from "./types";

// Input level for a live meter. Audio analysis stays on the device.
export interface LevelSource {
  level(): number;
}

type Phase = "idle" | "starting" | "recording" | "transcribing";

// Levels are the RMS of samples in -1..1, smoothed over a few tens of milliseconds.
const SPEECH = 0.04; // clear speech; a second of it lets a pause end the recording
const PAUSE = 0.028; // below this is a pause; the gap to SPEECH avoids flicker
const VOICE = 0.018; // anything voice-like at all
const ARMED_MS = 1000; // speech needed before the silence timer starts
const HEARD_MS = 250; // voice-like sound needed before a clip is worth sending
const TICK_MS = 100;
const WAKE_MS = 600; // how long a suspended AudioContext may take to start
const UPLOAD_MS = 28000;

interface Analysis {
  meter: LevelSource;
  running(): boolean;
  close(): void;
}

interface Session {
  controller: AbortController;
  silenceMs: number;
  stream?: MediaStream;
  recorder?: MediaRecorder;
  analysis: Analysis | null;
  // Analysis ran for the whole recording, so "nothing heard" can be trusted.
  analysed: boolean;
  parts: Blob[];
  cap?: number;
  tick?: number;
  last: number;
  voiceMs: number;
  speechMs: number;
  quietMs: number;
  peak: number;
}

function shut(context: AudioContext | undefined) {
  try {
    void context?.close().catch(() => undefined);
  } catch {
    /* Already closed. */
  }
}

// Optional. A stream without audio tracks, a missing Web Audio API or a context that will
// not start all mean "no meter": the recording continues without auto-stop.
async function analyse(stream: MediaStream): Promise<Analysis | null> {
  if (typeof AudioContext === "undefined" || !stream.getAudioTracks().length)
    return null;
  let context: AudioContext | undefined;
  try {
    context = new AudioContext();
    // Throws for a stream without an audio track.
    const source = context.createMediaStreamSource(stream);
    const analyser = context.createAnalyser();
    analyser.fftSize = 1024;
    source.connect(analyser);
    // A context may start suspended outside a gesture. Waiting for it never blocks long.
    if (context.state !== "running")
      await Promise.race([
        context.resume(),
        new Promise((resolve) => window.setTimeout(resolve, WAKE_MS)),
      ]);
    if (context.state !== "running") throw new Error("suspended");
    const audio = context;
    const precise = typeof analyser.getFloatTimeDomainData === "function";
    const floats = new Float32Array(analyser.fftSize);
    const bytes = new Uint8Array(analyser.fftSize);
    let value = 0;
    let last = 0;
    const meter: LevelSource = {
      level() {
        if (audio.state !== "running") return 0;
        let sum = 0;
        if (precise) {
          analyser.getFloatTimeDomainData(floats);
          for (let i = 0; i < floats.length; i++) sum += floats[i] * floats[i];
        } else {
          analyser.getByteTimeDomainData(bytes);
          for (let i = 0; i < bytes.length; i++) {
            const sample = (bytes[i] - 128) / 128;
            sum += sample * sample;
          }
        }
        const rms = Math.sqrt(sum / analyser.fftSize);
        const now = performance.now();
        const dt = last ? Math.min(now - last, 250) : TICK_MS;
        last = now;
        // Rise fast, fall slowly: short gaps between words are not pauses.
        const tau = rms > value ? 30 : 150;
        value += (rms - value) * (1 - Math.exp(-dt / tau));
        return Math.min(1, Math.max(0, value));
      },
    };
    return {
      meter,
      running: () => audio.state === "running",
      close: () => {
        try {
          source.disconnect();
        } catch {
          /* Already disconnected. */
        }
        shut(audio);
      },
    };
  } catch {
    shut(context);
    return null;
  }
}

// Stops the microphone and the analysis. Safe to call more than once.
function release(session: Session) {
  window.clearTimeout(session.cap);
  window.clearInterval(session.tick);
  session.analysis?.close();
  session.analysis = null;
  session.stream?.getTracks().forEach((track) => track.stop());
}

// Ends the recording; its `stop` handler uploads the clip.
function halt(session: Session) {
  window.clearTimeout(session.cap);
  window.clearInterval(session.tick);
  const recorder = session.recorder;
  if (recorder && recorder.state !== "inactive") recorder.stop();
}

// Discards everything: nothing is uploaded and no callback runs.
function abandon(session: Session) {
  session.controller.abort();
  try {
    halt(session);
  } catch {
    /* The recorder already stopped. */
  }
  release(session);
}

// Runs every TICK_MS while analysis works. The silence timer starts only after a second of
// speech, so a slow start never ends the recording.
function watch(session: Session) {
  const analysis = session.analysis;
  if (!analysis || session.recorder?.state !== "recording") return;
  const now = performance.now();
  const dt = Math.min(now - session.last, 500);
  session.last = now;
  if (!analysis.running()) {
    // For example a phone call took the microphone. Keep recording; never guess silence.
    session.analysed = false;
    session.quietMs = 0;
    return;
  }
  const level = analysis.meter.level();
  session.peak = Math.max(level, session.peak * Math.exp(-dt / 8000));
  if (level >= VOICE) session.voiceMs += dt;
  if (level >= SPEECH) session.speechMs += dt;
  // Loud speakers get a higher pause level, so steady background noise still ends a turn.
  const pause = Math.min(0.06, Math.max(PAUSE, session.peak * 0.12));
  if (level >= pause) session.quietMs = 0;
  else if (session.speechMs >= ARMED_MS) session.quietMs += dt;
  if (session.quietMs >= session.silenceMs) halt(session);
}

async function emptyTranscript(result: Response) {
  try {
    const body: unknown = await result.json();
    const detail =
      body && typeof body === "object"
        ? (body as { detail?: unknown }).detail
        : undefined;
    return typeof detail === "string" && detail.includes("empty_response");
  } catch {
    return false;
  }
}

// Keep the recording in memory. Unmounting (including locking) discards it.
// Recording only starts from `start()`, which the page calls after consent and a tap.
// The transcript goes to `onText` for the farmer to review; nothing is sent from here.
export function useDictation(
  locale: SupportedLocale,
  onText: (text: string) => void,
  onError: (status?: number, reason?: "no_speech") => void,
  options: { silenceMs?: number; maxMs?: number } = {},
) {
  const silenceMs = options.silenceMs ?? 2500;
  const maxMs = options.maxMs ?? 28000;
  const [phase, setPhase] = useState<Phase>("idle");
  const [meter, setMeter] = useState<LevelSource | null>(null);
  const [deadline, setDeadline] = useState<number | null>(null);
  const current = useRef<Session | null>(null);
  const handlers = useRef({ onText, onError });
  useEffect(() => {
    handlers.current = { onText, onError };
  });
  useEffect(
    () => () => {
      const session = current.current;
      current.current = null;
      if (session) abandon(session);
    },
    [],
  );

  // Only the live recording may change what the composer shows.
  function settle(session: Session) {
    if (current.current !== session) return false;
    current.current = null;
    setMeter(null);
    setDeadline(null);
    setPhase("idle");
    return true;
  }

  async function finish(
    session: Session,
    mic: MediaRecorder,
    consent: string,
    language: SupportedLocale,
  ) {
    const analysed = session.analysed;
    const heard = session.voiceMs >= HEARD_MS;
    release(session);
    if (session.controller.signal.aborted || current.current !== session)
      return;
    setMeter(null);
    setDeadline(null);
    const clip = new Blob(session.parts, {
      type: mic.mimeType || session.parts[0]?.type || "audio/webm",
    });
    // Nothing was said: ask again instead of sending silence away.
    if ((analysed && !heard) || !clip.size) {
      if (settle(session)) handlers.current.onError(undefined, "no_speech");
      return;
    }
    setPhase("transcribing");
    const form = new FormData();
    form.set("file", clip, "clip");
    form.set("locale", language);
    form.set("consent_id", consent);
    const signal = session.controller.signal;
    try {
      // A missed deadline fails the request but leaves `signal` alone, so the farmer
      // still hears about it; only a cancel or unmount stays silent.
      const result = await apiFetch("/api/v1/assistant/transcribe", {
        method: "POST",
        body: form,
        signal: withDeadline(signal, UPLOAD_MS),
      });
      if (signal.aborted) return;
      if (!result.ok) {
        const silent = result.status === 502 && (await emptyTranscript(result));
        if (!signal.aborted && settle(session))
          handlers.current.onError(
            result.status,
            silent ? "no_speech" : undefined,
          );
        return;
      }
      const data: unknown = await result.json().catch(() => null);
      const transcript =
        data && typeof data === "object"
          ? (data as { transcript?: unknown }).transcript
          : undefined;
      if (signal.aborted || !settle(session)) return;
      if (typeof transcript !== "string") handlers.current.onError();
      else if (!transcript.trim())
        handlers.current.onError(undefined, "no_speech");
      else handlers.current.onText(transcript.trim());
    } catch {
      if (!signal.aborted && settle(session)) handlers.current.onError();
    }
  }

  async function start(consent: string) {
    if (current.current) return;
    const session: Session = {
      controller: new AbortController(),
      silenceMs,
      analysis: null,
      analysed: false,
      parts: [],
      last: 0,
      voiceMs: 0,
      speechMs: 0,
      quietMs: 0,
      peak: 0,
    };
    current.current = session;
    const language = locale;
    const signal = session.controller.signal;
    setPhase("starting");
    try {
      session.stream = await navigator.mediaDevices.getUserMedia({
        audio: true,
      });
      if (signal.aborted) {
        release(session);
        return;
      }
      const mic = new MediaRecorder(session.stream);
      session.recorder = mic;
      mic.ondataavailable = (event) => {
        if (event.data.size) session.parts.push(event.data);
      };
      mic.onerror = () => {
        if (signal.aborted) return;
        abandon(session);
        if (settle(session)) handlers.current.onError();
      };
      mic.onstop = () => void finish(session, mic, consent, language);
      session.analysis = await analyse(session.stream);
      if (signal.aborted) {
        release(session);
        return;
      }
      mic.start();
      const now = performance.now();
      session.last = now;
      session.analysed = !!session.analysis;
      setPhase("recording");
      setMeter(session.analysis?.meter ?? null);
      setDeadline(now + maxMs);
      session.cap = window.setTimeout(() => halt(session), maxMs);
      if (session.analysis)
        session.tick = window.setInterval(() => watch(session), TICK_MS);
    } catch {
      const live = !signal.aborted;
      abandon(session);
      if (live && settle(session)) handlers.current.onError();
    }
  }

  return {
    phase,
    start,
    meter,
    deadline,
    // Discards the recording or the pending transcript.
    cancel: () => {
      const session = current.current;
      current.current = null;
      if (session) abandon(session);
      setMeter(null);
      setDeadline(null);
      setPhase("idle");
    },
    // Ends the recording now; the clip is transcribed as usual.
    stop: () => {
      const session = current.current;
      if (session?.recorder?.state === "recording") halt(session);
    },
  };
}
