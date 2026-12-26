"use client";

import React from "react";
import { useI18n } from "@/lib/i18n";

interface TranscriptReviewProps {
  transcript: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  submitLabel: string;
  disabled?: boolean;
}

export function TranscriptReview({
  transcript,
  onChange,
  onSubmit,
  submitLabel,
  disabled,
}: TranscriptReviewProps) {
  const { t } = useI18n();

  return (
    <section className="card" aria-label={t("voice.transcriptLabel")}>
      <div className="field">
        <label htmlFor="voice-transcript-input">{t("voice.transcriptLabel")}</label>
        <textarea
          id="voice-transcript-input"
          value={transcript}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Describe machine, labour, soil card, or seed check request"
        />
      </div>
      <p className="quiet-box">{t("voice.proposalOnlyNote")}</p>
      <button
        type="button"
        className="btn btn-full"
        disabled={disabled || !transcript.trim()}
        onClick={onSubmit}
      >
        {submitLabel}
      </button>
    </section>
  );
}
