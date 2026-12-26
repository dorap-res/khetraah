"use client";

import React, { useEffect, useRef, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { SupportButton } from "./SupportButton";

interface VoiceInputProps {
  onTranscriptReady: (text: string) => void;
}

/**
 * VoiceInput component.
 * Guardrails:
 * - NEVER autoplays audio or starts microphone recording on page load.
 * - Requires explicit microphone consent before enabling recording controls.
 * - Provides Start, Stop, Cancel buttons, live elapsed timer, upload progress + manual retry,
 *   and human/text fallback when microphone is unsupported or audio is weak.
 */
export function VoiceInput({ onTranscriptReady }: VoiceInputProps) {
  const { locale, t } = useI18n();
  const [micConsentGranted, setMicConsentGranted] = useState(false);
  const [recording, setRecording] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [uploadPercent, setUploadPercent] = useState<number | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [micSupported, setMicSupported] = useState(true);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (typeof navigator !== "undefined") {
      setMicSupported(Boolean(navigator.mediaDevices && navigator.mediaDevices.getUserMedia));
    }
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, []);

  const stopTimer = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  const handleStart = () => {
    if (!micConsentGranted) return;
    setUploadError(null);
    setUploadPercent(null);
    setElapsedSec(0);
    setRecording(true);
    timerRef.current = setInterval(() => {
      setElapsedSec((prev) => prev + 1);
    }, 1000);
  };

  const simulateUploadAndTranscribe = () => {
    setUploadError(null);
    setUploadPercent(35);
    setTimeout(() => {
      setUploadPercent(100);
      const sampleByLocale =
        locale === "mr"
          ? "शुक्रवारी २ एकर पूर्व शेतासाठी रोटाव्हेटर आणि शनिवारी ४ मजूर हवे आहेत"
          : locale === "hi"
            ? "शुक्रवार को 2 एकड़ पूर्व खेत के लिए रोटावेटर और शनिवार को 4 मजदूर चाहिए"
            : "Need a rotavator for 2 acres East field on Friday and 4 workers on Saturday";
      onTranscriptReady(sampleByLocale);
    }, 250);
  };

  const handleStop = () => {
    stopTimer();
    setRecording(false);
    simulateUploadAndTranscribe();
  };

  const handleCancel = () => {
    stopTimer();
    setRecording(false);
    setElapsedSec(0);
    setUploadPercent(null);
    setUploadError(null);
  };

  const formatTimer = (s: number) => {
    const mins = Math.floor(s / 60);
    const secs = s % 60;
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
  };

  return (
    <section className="card" aria-label={t("voice.title")}>
      <h3>{t("voice.title")}</h3>

      {!micConsentGranted ? (
        <div className="quiet-box">
          <strong>{t("voice.micConsentTitle")}</strong>
          <p>{t("voice.micConsentBody")}</p>
          <div className="btn-row" style={{ marginTop: "8px" }}>
            <button
              type="button"
              className="btn"
              onClick={() => setMicConsentGranted(true)}
            >
              {t("voice.grantMicConsent")}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={simulateUploadAndTranscribe}
            >
              {t("voice.useSampleTranscript")}
            </button>
          </div>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
          <div className="kv-row">
            <span className="kv-key">{t("voice.timerLabel")}</span>
            <span className="kv-val money" aria-live="polite">
              {formatTimer(elapsedSec)}
            </span>
          </div>

          <div className="btn-row">
            {!recording ? (
              <button
                type="button"
                className="btn"
                disabled={!micSupported}
                onClick={handleStart}
              >
                {t("voice.startRecording")}
              </button>
            ) : (
              <>
                <button type="button" className="btn" onClick={handleStop}>
                  {t("voice.stopRecording")}
                </button>
                <button type="button" className="btn btn-danger" onClick={handleCancel}>
                  {t("voice.cancelRecording")}
                </button>
              </>
            )}
            <button
              type="button"
              className="btn btn-secondary"
              onClick={simulateUploadAndTranscribe}
            >
              {t("voice.useSampleTranscript")}
            </button>
          </div>

          {uploadPercent !== null && (
            <div className="quiet-box" aria-live="polite">
              {t("voice.uploadProgress")}: {uploadPercent}%
            </div>
          )}

          {uploadError && (
            <div className="banner banner-error" role="alert">
              <p>{uploadError}</p>
              <button type="button" className="btn btn-secondary" onClick={simulateUploadAndTranscribe}>
                {t("voice.uploadRetry")}
              </button>
            </div>
          )}
        </div>
      )}

      <p className="muted">{t("voice.fallbackNotice")}</p>
      <SupportButton />
    </section>
  );
}
