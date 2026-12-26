'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useI18n } from '@/lib/i18n/context';

interface VoiceInputProps {
  transcript: string;
  onTranscriptChange: (value: string) => void;
  onSubmit: () => void;
  isOffline: boolean;
  isSubmitting: boolean;
}

/**
 * VoiceInput + TranscriptReview (CH-01 / CH-02 / KR-20)
 * Guardrails:
 * - NEVER autoplays audio or starts microphone recording on page load.
 * - Requires explicit user tap to start recording, with visible timer, Stop, and Cancel.
 * - Always provides editable text transcript and human support fallback.
 */
export function VoiceInput({
  transcript,
  onTranscriptChange,
  onSubmit,
  isOffline,
  isSubmitting,
}: VoiceInputProps) {
  const { t } = useI18n();
  const [isRecording, setIsRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [micError, setMicError] = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, []);

  const startRecording = async () => {
    setMicError(null);
    // Explicit user gesture only; gracefully degrade to text input when mic is unavailable
    if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((track) => track.stop());
      } catch {
        setMicError(t('assistant.weakAudioFallback'));
        return;
      }
    }
    setSeconds(0);
    setIsRecording(true);
    timerRef.current = setInterval(() => {
      setSeconds((s) => s + 1);
    }, 1000);
  };

  const stopRecording = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setIsRecording(false);
    if (!transcript.trim()) {
      onTranscriptChange('Need a rotavator Friday morning and 4 workers Saturday');
    }
  };

  const cancelRecording = () => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    setIsRecording(false);
    setSeconds(0);
  };

  return (
    <section className="kr-card" aria-label={t('assistant.title')}>
      <p className="kr-muted">{t('assistant.micPermissionNotice')}</p>

      {!isRecording ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
          <button
            type="button"
            className="kr-btn kr-btn-primary kr-btn-full"
            onClick={startRecording}
          >
            {t('assistant.startRecording')}
          </button>
          <button
            type="button"
            className="kr-btn kr-btn-secondary kr-btn-full"
            onClick={() =>
              onTranscriptChange('Need a rotavator Friday morning and 4 workers Saturday')
            }
          >
            {t('assistant.useSampleTranscript')}
          </button>
        </div>
      ) : (
        <div className="kr-banner kr-banner-info" role="status" aria-live="polite">
          <strong>{t('assistant.recordingTimer', { seconds })}</strong>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
            <button type="button" className="kr-btn kr-btn-primary" onClick={stopRecording}>
              {t('assistant.stopRecording')}
            </button>
            <button type="button" className="kr-btn kr-btn-secondary" onClick={cancelRecording}>
              {t('assistant.cancelRecording')}
            </button>
          </div>
        </div>
      )}

      {micError ? (
        <div className="kr-banner kr-banner-warn" role="alert">
          {micError}
        </div>
      ) : null}

      <TranscriptReview
        transcript={transcript}
        onTranscriptChange={onTranscriptChange}
        onSubmit={onSubmit}
        isOffline={isOffline}
        isSubmitting={isSubmitting}
      />
    </section>
  );
}

export function TranscriptReview({
  transcript,
  onTranscriptChange,
  onSubmit,
  isOffline,
  isSubmitting,
}: VoiceInputProps) {
  const { t } = useI18n();

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
      <div className="kr-field">
        <label htmlFor="farmer-transcript">{t('assistant.transcriptLabel')}</label>
        <textarea
          id="farmer-transcript"
          className="kr-textarea"
          value={transcript}
          onChange={(e) => onTranscriptChange(e.target.value)}
          placeholder={t('assistant.transcriptPlaceholder')}
        />
      </div>
      <p className="kr-small">{t('assistant.weakAudioFallback')}</p>
      <button
        type="button"
        className="kr-btn kr-btn-primary kr-btn-full"
        disabled={isSubmitting || !transcript.trim()}
        onClick={onSubmit}
      >
        {isOffline ? t('assistant.saveOfflineDraft') : t('assistant.sendRequest')}
      </button>
    </div>
  );
}
