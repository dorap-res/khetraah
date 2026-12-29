"use client";
import { SpeakerHigh, Stop } from "@phosphor-icons/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { apiFetch, withDeadline } from "@/lib/api";
import {
  deviceSpeechSupported,
  pickDeviceVoice,
  speakOnDevice,
  useDeviceVoices,
} from "@/lib/deviceVoice";
import { useLocale } from "@/lib/i18n/LocaleProvider";
import type { SupportedLocale } from "@/lib/i18n";
import type { Message } from "./ChatSession";

export type ReadbackMode = "hosted" | "device" | "none";

// 20 ms of 8 kHz silence. Playing it muted during the first tap lets iOS Safari play
// spoken answers later without another tap.
const SILENT_WAV =
  "data:audio/wav;base64,UklGRsQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YaAAAACA" +
  "gICA".repeat(53);
// Events that carry a user gesture for media playback in at least one browser engine.
const GESTURES = ["pointerdown", "touchend", "click", "keydown"] as const;
const SPEAK_MS = 28000;

// Everything one conversation's player owns. Nothing here is React state.
class Speaker {
  audio: HTMLAudioElement | null = null;
  url: string | null = null;
  request: AbortController | null = null;
  // Cancels the device speech in progress.
  hush: (() => void) | null = null;
  // The playback that may still change state; replaced or cleared by every stop.
  session: object | null = null;
  index: number | undefined = undefined;
  // Set while the silent unlock clip owns the element.
  unlocking: object | null = null;

  element() {
    if (!this.audio) {
      this.audio = new Audio();
      this.audio.preload = "auto";
    }
    return this.audio;
  }

  // Stops any fetch, playback or device speech. Never touches React state.
  release() {
    this.session = null;
    this.index = undefined;
    this.request?.abort();
    this.request = null;
    this.hush?.();
    this.hush = null;
    const player = this.audio;
    if (player) {
      // Cleared before pausing: this pause is ours, not one from outside.
      player.onended = null;
      player.onpause = null;
      player.onerror = null;
      if (!this.unlocking) {
        player.pause();
        if (player.hasAttribute("src")) {
          player.removeAttribute("src");
          player.load();
        }
      }
    }
    if (this.url) {
      URL.revokeObjectURL(this.url);
      this.url = null;
    }
  }

  // iOS only lets an element play later if it once played during a gesture.
  prime() {
    if (this.session || this.url) return;
    const player = this.element();
    const token = {};
    this.unlocking = token;
    const reset = () => {
      if (this.unlocking !== token) return;
      this.unlocking = null;
      player.pause();
      player.removeAttribute("src");
      player.load();
      player.muted = false;
    };
    try {
      player.muted = true;
      player.src = SILENT_WAV;
      const started = player.play();
      if (started) started.then(reset, reset);
      else reset();
    } catch {
      reset();
    }
  }
}

// One player per conversation. A second Listen action cancels the first fetch or playback;
// the same Listen action again stops it.
export function useReadback(
  onError: (status?: number, auto?: boolean) => void,
) {
  const { settings } = useLocale();
  const hosted = !!settings.voice;
  // The device's own speech engine is only for tap-to-listen when hosted voice is off.
  const device = !hosted && settings.device_voice !== false;
  const voices = useDeviceVoices(device);
  const [speaker] = useState(() => new Speaker());
  const [playing, setPlaying] = useState<number>();
  const [loading, setLoading] = useState(false);
  const report = useRef(onError);
  useEffect(() => {
    report.current = onError;
  });
  const voiceFor = useMemo(() => {
    const chosen = new Map<string, SpeechSynthesisVoice | undefined>();
    return (locale: string) => {
      if (!chosen.has(locale)) chosen.set(locale, pickDeviceVoice(locale, voices));
      return chosen.get(locale);
    };
  }, [voices]);

  useEffect(() => () => speaker.release(), [speaker]);
  // Leaving the conversation always silences the device, even after speech ended.
  useEffect(() => {
    if (!device) return;
    return () => {
      if (deviceSpeechSupported()) window.speechSynthesis.cancel();
    };
  }, [device]);
  useEffect(() => {
    if (!hosted) return;
    const unlock = (event: Event) => {
      speaker.prime();
      // A touch pointerdown carries no gesture; its touchend or click will.
      const gesture =
        event.type !== "pointerdown" ||
        (event as PointerEvent).pointerType === "mouse";
      if (gesture) detach();
    };
    const detach = () =>
      GESTURES.forEach((type) =>
        window.removeEventListener(type, unlock, { capture: true }),
      );
    GESTURES.forEach((type) =>
      window.addEventListener(type, unlock, { capture: true, passive: true }),
    );
    return detach;
  }, [hosted, speaker]);

  function available(locale: SupportedLocale): ReadbackMode {
    if (hosted) return "hosted";
    if (device && deviceSpeechSupported() && voiceFor(locale)) return "device";
    return "none";
  }

  function stop() {
    speaker.release();
    setPlaying(undefined);
    setLoading(false);
  }

  async function play(
    index: number,
    message: Message,
    permission: string,
    auto = false,
  ) {
    const mode = available(message.locale);
    // On-device speech is tap-to-listen only.
    if (mode === "device" && auto) return;
    const again = speaker.index === index;
    stop();
    const text = message.content.trim();
    if (again || !text || mode === "none") return;
    const session = {};
    speaker.session = session;
    speaker.index = index;
    setPlaying(index);
    const live = () => speaker.session === session;
    const fail = (status?: number) => {
      if (!live()) return;
      stop();
      report.current(status, auto);
    };
    if (mode === "device") {
      const voice = voiceFor(message.locale);
      if (!voice) {
        fail();
        return;
      }
      speaker.hush = speakOnDevice(text, voice, {
        onEnd: () => {
          if (live()) stop();
        },
        onError: () => fail(),
      });
      return;
    }
    if (!permission) {
      fail();
      return;
    }
    const controller = new AbortController();
    speaker.request = controller;
    setLoading(true);
    try {
      const res = await apiFetch("/api/v1/assistant/speak", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text,
          locale: message.locale,
          consent_id: permission,
        }),
        signal: withDeadline(controller.signal, SPEAK_MS),
      });
      if (!live()) return;
      if (!res.ok) {
        fail(res.status);
        return;
      }
      const blob = await res.blob();
      if (!live()) return;
      const player = speaker.element();
      // The answer takes the element over from the unlock clip.
      speaker.unlocking = null;
      const url = URL.createObjectURL(blob);
      speaker.url = url;
      player.onended = () => {
        if (live()) stop();
      };
      // Earbuds disconnecting, a call, or the lock-screen and media controls pause the
      // element without an `ended`: show Listen again instead of a Stop for nothing.
      // `pause` arrives a task late, so one left over from the unlock clip or the
      // previous answer finds this answer playing and is ignored. At a natural end
      // `ended` is already true and `onended` stops instead.
      player.onpause = () => {
        if (live() && player.paused && !player.ended) stop();
      };
      player.onerror = () => fail();
      player.muted = false;
      player.src = url;
      await player.play();
      if (live()) setLoading(false);
    } catch {
      fail();
    }
  }

  return { play, stop, playing, loading, available };
}

export function VoiceReadbackBar({
  active,
  loading,
  disabled,
  onClick,
  mode,
}: {
  active: boolean;
  loading: boolean;
  disabled: boolean;
  onClick: () => void;
  mode?: ReadbackMode;
}) {
  const { listen, stop, t, ui } = useLocale();
  const speaking = active && !loading;
  return (
    <button
      type="button"
      className="listen"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={active}
      data-state={speaking ? "speaking" : active ? "loading" : undefined}
      title={
        mode === "device"
          ? ui.deviceVoice
          : speaking
            ? ui.speaking
            : undefined
      }
    >
      {active ? (
        <>
          <Stop />
          {loading ? t.dialog.processing : stop}
          {speaking && (
            <span className="listen-bars" aria-hidden="true">
              <span />
              <span />
              <span />
            </span>
          )}
        </>
      ) : (
        <>
          <SpeakerHigh />
          {listen}
        </>
      )}
    </button>
  );
}
