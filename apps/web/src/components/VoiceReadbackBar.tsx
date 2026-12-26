"use client";

import { useEffect, useState } from "react";
import type { SupportedLocale } from "@/lib/i18n/messages";

export interface VoiceReadbackBarProps {
  locale: SupportedLocale;
  sectionLabel: string;
  listenLabel: string;
  stopLabel: string;
  plotLine: string;
  plotSubline: string;
  readbackText: string;
  transcriptLabel: string;
  fallbackNote: string;
  speakingAnnouncement: string;
  stoppedAnnouncement: string;
  fallbackAnnouncement: string;
  onAnnounce?: (message: string) => void;
}

export function VoiceReadbackBar({
  locale,
  sectionLabel,
  listenLabel,
  stopLabel,
  plotLine,
  plotSubline,
  readbackText,
  transcriptLabel,
  fallbackNote,
  speakingAnnouncement,
  stoppedAnnouncement,
  fallbackAnnouncement,
  onAnnounce,
}: VoiceReadbackBarProps) {
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [showTranscript, setShowTranscript] = useState(false);
  const [usedFallback, setUsedFallback] = useState(false);

  // Stop any active utterance if locale changes or component unmounts (never auto-play).
  useEffect(() => {
    setIsSpeaking(false);
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore browser cancel errors
      }
    }
    return () => {
      if (typeof window !== "undefined" && "speechSynthesis" in window) {
        try {
          window.speechSynthesis.cancel();
        } catch {
          // Ignore browser cancel errors
        }
      }
    };
  }, [locale]);

  function handleListenClick() {
    const canSpeak =
      typeof window !== "undefined" &&
      "speechSynthesis" in window &&
      typeof window.speechSynthesis?.speak === "function" &&
      typeof SpeechSynthesisUtterance !== "undefined";

    if (isSpeaking && canSpeak) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore
      }
      setIsSpeaking(false);
      onAnnounce?.(stoppedAnnouncement);
      return;
    }

    if (!canSpeak) {
      setUsedFallback(true);
      setShowTranscript(true);
      onAnnounce?.(fallbackAnnouncement);
      return;
    }

    try {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(readbackText);
      utterance.lang = locale;
      utterance.rate = 0.95;
      utterance.onend = () => setIsSpeaking(false);
      utterance.onerror = () => {
        setIsSpeaking(false);
        setUsedFallback(true);
        setShowTranscript(true);
      };
      setIsSpeaking(true);
      setUsedFallback(false);
      setShowTranscript(true);
      window.speechSynthesis.speak(utterance);
      onAnnounce?.(speakingAnnouncement);
    } catch {
      setIsSpeaking(false);
      setUsedFallback(true);
      setShowTranscript(true);
      onAnnounce?.(fallbackAnnouncement);
    }
  }

  return (
    <section className="voice-status-banner" aria-label={sectionLabel}>
      <div className="voice-status-row">
        <button
          type="button"
          id="voice-readback-btn"
          className={`voice-listen-btn ${isSpeaking ? "speaking" : ""}`}
          aria-pressed={isSpeaking}
          onClick={handleListenClick}
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
            <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
            <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
          </svg>
          <span>{isSpeaking ? stopLabel : listenLabel}</span>
        </button>
        <div className="voice-status-meta">
          <p className="voice-plot-line">{plotLine}</p>
          <p className="voice-plot-subline">{plotSubline}</p>
        </div>
      </div>
      {showTranscript && (
        <div
          id="voice-transcript-fallback"
          className="voice-transcript-box"
          data-fallback={usedFallback ? "true" : "false"}
        >
          <strong className="voice-transcript-heading">{transcriptLabel}</strong>
          <p className="voice-transcript-text">{readbackText}</p>
          {usedFallback && <p className="voice-fallback-note">{fallbackNote}</p>}
        </div>
      )}
    </section>
  );
}
