'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useLocale, useReadback } from '@/i18n/LocaleContext';
import { OfflineNotice } from './OfflineNotice';

export interface VoiceInputProps {
  isOffline: boolean;
  onDraftSaved?: (transcript: string) => void;
}

type UploadState = 'idle' | 'uploading' | 'saved' | 'failed';

export function VoiceInput({ isOffline, onDraftSaved }: VoiceInputProps) {
  const { messages } = useLocale();
  const { speakReadback } = useReadback();

  // Explicit consent required; NEVER auto-records or auto-plays.
  const [hasConsent, setHasConsent] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [transcript, setTranscript] = useState('');
  const [uploadState, setUploadState] = useState<UploadState>('idle');
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    if (!isRecording) {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
      return;
    }
    timerRef.current = setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [isRecording]);

  const formatTimer = (seconds: number) => {
    const mins = String(Math.floor(seconds / 60)).padStart(2, '0');
    const secs = String(seconds % 60).padStart(2, '0');
    return `${mins}:${secs}`;
  };

  const handleStartRecording = () => {
    if (!hasConsent) return;
    setElapsedSeconds(0);
    setUploadState('idle');
    setIsRecording(true);
  };

  const handleStopRecording = () => {
    setIsRecording(false);
    if (!transcript.trim()) {
      setTranscript('Need a rotavator Friday 1–3 pm and four cleanup workers Saturday.');
    }
  };

  const handleCancelRecording = () => {
    setIsRecording(false);
    setElapsedSeconds(0);
    setUploadState('idle');
  };

  const handleUploadSubmit = () => {
    if (!transcript.trim()) return;
    if (isOffline) {
      setUploadState('failed');
      return;
    }
    setUploadState('uploading');
    setTimeout(() => {
      setUploadState('saved');
      onDraftSaved?.(transcript.trim());
    }, 120);
  };

  return (
    <section className="kr-card" aria-labelledby="kr-voice-heading">
      <h2 id="kr-voice-heading">{messages.voiceHeading}</h2>
      <p className="kr-muted">{messages.voiceSubheading}</p>

      {isOffline ? <OfflineNotice /> : null}

      <label className="kr-check-row" htmlFor="kr-voice-consent">
        <input
          id="kr-voice-consent"
          type="checkbox"
          className="kr-checkbox"
          checked={hasConsent}
          onChange={(e) => setHasConsent(e.target.checked)}
        />
        <span className="kr-check-text">{messages.voiceConsentLabel}</span>
      </label>

      <div className="kr-actions">
        <button
          type="button"
          className="kr-btn kr-btn-primary"
          disabled={!hasConsent || isRecording}
          aria-pressed={isRecording}
          onClick={handleStartRecording}
        >
          <span aria-hidden="true">●</span>
          <span>{messages.voiceStartRecord}</span>
        </button>
        <button
          type="button"
          className="kr-btn kr-btn-secondary"
          disabled={!isRecording}
          onClick={handleStopRecording}
        >
          {messages.voiceStopRecord}
        </button>
        <button
          type="button"
          className="kr-btn kr-btn-danger"
          disabled={!isRecording && elapsedSeconds === 0}
          onClick={handleCancelRecording}
        >
          {messages.voiceCancelRecord}
        </button>
      </div>

      <p className="kr-quiet" aria-live="polite" data-testid="voice-timer">
        {messages.voiceRecordingTimer}: <strong className="kr-money">{formatTimer(elapsedSeconds)}</strong>
      </p>

      <div className="kr-field">
        <label htmlFor="kr-voice-transcript">{messages.voiceTranscriptLabel}</label>
        <textarea
          id="kr-voice-transcript"
          className="kr-textarea"
          value={transcript}
          placeholder={messages.voiceTranscriptPlaceholder}
          onChange={(e) => {
            setTranscript(e.target.value);
            if (uploadState !== 'idle') setUploadState('idle');
          }}
        />
      </div>

      <div className="kr-actions">
        <button
          type="button"
          className="kr-btn kr-btn-secondary"
          onClick={() => setTranscript('Need a rotavator Friday 1–3 pm and four cleanup workers Saturday.')}
        >
          {messages.voiceUseSampleTranscript}
        </button>
        <button
          type="button"
          className="kr-btn kr-btn-secondary"
          disabled={!transcript.trim()}
          onClick={() => speakReadback(transcript)}
        >
          <span aria-hidden="true">🔊</span>
          <span>{messages.voiceReadbackButton}</span>
        </button>
      </div>

      <div className="kr-actions">
        <button
          type="button"
          className="kr-btn kr-btn-primary"
          disabled={!transcript.trim() || uploadState === 'uploading'}
          onClick={handleUploadSubmit}
        >
          {messages.voiceUploadSubmit}
        </button>
        {uploadState === 'failed' ? (
          <button
            type="button"
            className="kr-btn kr-btn-secondary"
            onClick={handleUploadSubmit}
          >
            {messages.voiceUploadRetry}
          </button>
        ) : null}
      </div>

      {uploadState === 'saved' ? (
        <div role="status" className="kr-quiet">
          {messages.voiceUploadSuccess}
        </div>
      ) : null}

      {uploadState === 'failed' ? (
        <div role="alert" className="kr-alert kr-alert-error">
          {messages.voiceUploadError}
        </div>
      ) : null}

      <p className="kr-muted">{messages.voiceTextFallbackNote}</p>
    </section>
  );
}
