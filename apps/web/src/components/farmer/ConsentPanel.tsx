'use client';

import React from 'react';

interface ConsentPanelProps {
  title: string;
  checkboxLabel: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  submitLabel: string;
  onSubmit: () => void;
  disabled?: boolean;
  helperText?: string;
}

export function ConsentPanel({
  title,
  checkboxLabel,
  checked,
  onCheckedChange,
  submitLabel,
  onSubmit,
  disabled = false,
  helperText,
}: ConsentPanelProps) {
  return (
    <section className="kr-card" aria-label={title}>
      <h2 className="kr-h2">{title}</h2>
      {helperText ? <p className="kr-small">{helperText}</p> : null}
      <label className="kr-check-label">
        <input
          type="checkbox"
          checked={checked}
          onChange={(e) => onCheckedChange(e.target.checked)}
        />
        <span>{checkboxLabel}</span>
      </label>
      <button
        type="button"
        className="kr-btn kr-btn-primary kr-btn-full"
        disabled={disabled || !checked}
        onClick={onSubmit}
      >
        {submitLabel}
      </button>
    </section>
  );
}
