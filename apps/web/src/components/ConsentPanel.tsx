'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useLocale } from '@/i18n/LocaleContext';
import { OfflineNotice } from './OfflineNotice';

export interface ConsentPanelProps {
  id: string;
  heading?: string;
  checkboxLabel: string;
  confirmLabel: string;
  cancelHref: string;
  isOffline: boolean;
  onConfirm: () => void;
  confirmedNotice?: string | null;
}

export function ConsentPanel({
  id,
  heading,
  checkboxLabel,
  confirmLabel,
  cancelHref,
  isOffline,
  onConfirm,
  confirmedNotice,
}: ConsentPanelProps) {
  const { messages } = useLocale();
  // Never default checked (PRD Section 14.3).
  const [checked, setChecked] = useState(false);

  return (
    <section className="kr-card" aria-labelledby={`${id}-heading`}>
      <h2 id={`${id}-heading`}>{heading ?? messages.consentHeading}</h2>

      {isOffline ? <OfflineNotice /> : null}

      <label className="kr-check-row" htmlFor={`${id}-checkbox`}>
        <input
          id={`${id}-checkbox`}
          type="checkbox"
          className="kr-checkbox"
          checked={checked}
          onChange={(e) => setChecked(e.target.checked)}
        />
        <span className="kr-check-text">{checkboxLabel}</span>
      </label>

      <div className="kr-actions">
        <button
          type="button"
          className="kr-btn kr-btn-primary"
          disabled={!checked || isOffline}
          onClick={onConfirm}
        >
          {confirmLabel}
        </button>
        <Link href={cancelHref} className="kr-btn kr-btn-secondary">
          {messages.consentCancelCta}
        </Link>
      </div>

      {isOffline ? <p className="kr-muted">{messages.offlineActionDisabled}</p> : null}
      {confirmedNotice ? (
        <div role="status" className="kr-quiet">
          {confirmedNotice}
        </div>
      ) : null}
    </section>
  );
}
