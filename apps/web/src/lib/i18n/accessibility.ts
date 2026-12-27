import { useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/api";
import type { SupportedLocale } from "./types";

// Keep the recording in memory. Unmounting (including locking) discards it.
export function useDictation(
  locale: SupportedLocale,
  onText: (text: string) => void,
  onError: (status?: number) => void,
) {
  const [phase, setPhase] = useState<
    "idle" | "starting" | "recording" | "transcribing"
  >("idle");
  const recorder = useRef<MediaRecorder | null>(null);
  const timer = useRef<number>(undefined);
  const active = useRef<AbortController | null>(null);
  useEffect(
    () => () => {
      active.current?.abort();
      window.clearTimeout(timer.current);
      recorder.current?.stream.getTracks().forEach((track) => track.stop());
    },
    [],
  );

  async function start(consent: string) {
    const controller = new AbortController();
    active.current = controller;
    setPhase("starting");
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (controller.signal.aborted) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      const mic = new MediaRecorder(stream);
      recorder.current = mic;
      const parts: Blob[] = [];
      mic.ondataavailable = (e) => {
        if (e.data.size) parts.push(e.data);
      };
      mic.onerror = () => {
        controller.abort();
        mic.stream.getTracks().forEach((track) => track.stop());
        setPhase("idle");
        onError();
      };
      mic.onstop = async () => {
        if (active.current === controller) window.clearTimeout(timer.current);
        mic.stream.getTracks().forEach((track) => track.stop());
        if (controller.signal.aborted) return;
        setPhase("transcribing");
        const form = new FormData();
        form.set("file", new Blob(parts, { type: mic.mimeType }), "clip");
        form.set("locale", locale);
        form.set("consent_id", consent);
        try {
          const result = await apiFetch("/api/v1/assistant/transcribe", {
            method: "POST",
            body: form,
            signal: AbortSignal.any([
              controller.signal,
              AbortSignal.timeout(28000),
            ]),
          });
          if (controller.signal.aborted) return;
          if (!result.ok) onError(result.status);
          else {
            const { transcript } = await result.json();
            if (!controller.signal.aborted) onText(transcript);
          }
        } catch {
          if (!controller.signal.aborted) onError();
        } finally {
          if (!controller.signal.aborted) setPhase("idle");
        }
      };
      mic.start();
      setPhase("recording");
      timer.current = window.setTimeout(() => {
        if (mic.state === "recording") mic.stop();
      }, 28000);
    } catch {
      stream?.getTracks().forEach((track) => track.stop());
      if (!controller.signal.aborted) {
        setPhase("idle");
        onError();
      }
    }
  }
  return {
    phase,
    start,
    cancel: () => {
      active.current?.abort();
      window.clearTimeout(timer.current);
      const mic = recorder.current;
      if (mic?.state === "recording") mic.stop();
      mic?.stream.getTracks().forEach((track) => track.stop());
      setPhase("idle");
    },
    stop: () => {
      if (recorder.current?.state === "recording") recorder.current.stop();
    },
  };
}
