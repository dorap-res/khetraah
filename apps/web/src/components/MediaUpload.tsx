'use client';

import React, { useRef, useState } from 'react';
import { useLocale } from '@/i18n/LocaleContext';

export interface MediaUploadProps {
  id?: string;
  isOffline?: boolean;
}

export function MediaUpload({ id = 'kr-media-upload', isOffline = false }: MediaUploadProps) {
  const { messages } = useLocale();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [fileSizeKb, setFileSizeKb] = useState<number | null>(null);
  const [status, setStatus] = useState<'idle' | 'attached' | 'failed'>('idle');

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    setFileSizeKb(Math.max(1, Math.round(file.size / 1024)));
    setStatus(isOffline ? 'failed' : 'attached');
  };

  const handleRemove = () => {
    setFileName(null);
    setFileSizeKb(null);
    setStatus('idle');
    if (inputRef.current) {
      inputRef.current.value = '';
    }
  };

  return (
    <section className="kr-card" aria-labelledby={`${id}-heading`}>
      <h3 id={`${id}-heading`}>{messages.mediaUploadHeading}</h3>
      <p className="kr-muted">{messages.mediaUploadNote}</p>

      <div className="kr-field">
        <label htmlFor={id}>{messages.mediaUploadChooseFile}</label>
        <input
          ref={inputRef}
          id={id}
          type="file"
          accept="image/*,application/pdf"
          className="kr-input"
          onChange={handleFileChange}
        />
      </div>

      {fileName ? (
        <div className="kr-quiet" role="status">
          <strong>{fileName}</strong> ({fileSizeKb} KB)
        </div>
      ) : null}

      {fileName ? (
        <div className="kr-actions">
          {status === 'failed' ? (
            <button
              type="button"
              className="kr-btn kr-btn-secondary"
              disabled={isOffline}
              onClick={() => setStatus('attached')}
            >
              {messages.mediaUploadRetry}
            </button>
          ) : null}
          <button type="button" className="kr-btn kr-btn-danger" onClick={handleRemove}>
            {messages.mediaUploadRemove}
          </button>
        </div>
      ) : null}
    </section>
  );
}
