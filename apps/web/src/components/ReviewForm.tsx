'use client';

import React, { useState } from 'react';
import { useLocale } from '@/i18n/LocaleContext';
import { OfflineNotice } from './OfflineNotice';

export interface ReviewFormProps {
  isOffline: boolean;
  disabled?: boolean;
  onSubmitReview: (reason: string) => void;
}

export function ReviewForm({ isOffline, disabled = false, onSubmitReview }: ReviewFormProps) {
  const { messages } = useLocale();
  const [reason, setReason] = useState('');
  const [submitted, setSubmitted] = useState(false);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!reason.trim() || isOffline || disabled) return;
    onSubmitReview(reason.trim());
    setSubmitted(true);
    setReason('');
  };

  return (
    <section className="kr-card" aria-labelledby="kr-review-form-heading">
      <h2 id="kr-review-form-heading">{messages.opsReviewHeading}</h2>
      {isOffline ? <OfflineNotice /> : null}
      <form onSubmit={handleSubmit} className="kr-field">
        <label htmlFor="kr-review-reason">{messages.opsReviewReasonLabel}</label>
        <textarea
          id="kr-review-reason"
          className="kr-textarea"
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Agronomy qualification, evidence scope, and reason (no automated fertilizer dose)."
          required
        />
        <button
          type="submit"
          className="kr-btn kr-btn-primary kr-btn-full"
          disabled={!reason.trim() || isOffline || disabled}
        >
          {messages.opsReviewSubmitCta}
        </button>
      </form>
      {submitted ? (
        <p role="status" className="kr-quiet">
          {messages.statusApproved}
        </p>
      ) : null}
    </section>
  );
}
