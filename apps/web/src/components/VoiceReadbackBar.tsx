"use client";
import { SpeakerHigh, Stop } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import { apiFetch } from "@/lib/api";
import { useLocale } from "@/lib/i18n/LocaleProvider";
import type { Message } from "./ChatSession";

// One player per conversation. A second Listen action cancels the first fetch or playback.
export function useReadback(onError: (status?: number) => void) {
  const [playing, setPlaying] = useState<number>();
  const [loading, setLoading] = useState(false);
  const audio = useRef<HTMLAudioElement | null>(null);
  const request = useRef<AbortController | null>(null);
  function clear() {
    request.current?.abort();
    const player = audio.current;
    if (player) {
      player.pause();
      URL.revokeObjectURL(player.src);
      audio.current = null;
    }
  }
  function stop() {
    clear();
    setPlaying(undefined);
    setLoading(false);
  }
  useEffect(() => clear, []);
  async function play(index: number, message: Message, permission: string) {
    stop();
    if (playing === index) return;
    const controller = new AbortController();
    request.current = controller;
    setPlaying(index);
    setLoading(true);
    try {
      const res = await apiFetch("/api/v1/assistant/speak", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: message.content,
          locale: message.locale,
          consent_id: permission,
        }),
        signal: AbortSignal.any([
          controller.signal,
          AbortSignal.timeout(28000),
        ]),
      });
      if (controller.signal.aborted) return;
      if (!res.ok) {
        stop();
        onError(res.status);
        return;
      }
      const blob = await res.blob();
      if (controller.signal.aborted) return;
      const player = new Audio(URL.createObjectURL(blob));
      audio.current = player;
      player.onended = () => {
        if (!controller.signal.aborted) stop();
      };
      await player.play();
      if (!controller.signal.aborted) setLoading(false);
    } catch {
      if (!controller.signal.aborted) {
        stop();
        onError();
      }
    }
  }
  return { play, stop, playing, loading };
}

export function VoiceReadbackBar({
  active,
  loading,
  disabled,
  onClick,
}: {
  active: boolean;
  loading: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  const { listen, stop, t } = useLocale();
  return (
    <button
      type="button"
      className="listen"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={active}
    >
      {active ? (
        <>
          <Stop />
          {loading ? t.dialog.processing : stop}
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
