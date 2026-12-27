"use client";

import { useEffect, useId, useRef, useState } from "react";

export const PILOT_STEP_UP_PIN = "1234";

export interface HeaderLockButtonProps {
  locked: boolean;
  lockedLabel: string;
  unlockedLabel: string;
  onToggle: (triggerEl: HTMLElement | null) => void;
}

export function HeaderLockButton({
  locked,
  lockedLabel,
  unlockedLabel,
  onToggle,
}: HeaderLockButtonProps) {
  return (
    <button
      type="button"
      id="header-lock-btn"
      className={`lock-pill-btn ${locked ? "locked" : ""}`}
      aria-pressed={locked}
      onClick={(e) => onToggle(e.currentTarget)}
    >
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
        {locked ? (
          <path d="M7 11V7a5 5 0 0 1 10 0v4" />
        ) : (
          <path d="M7 11V7a5 5 0 0 1 9.9-1" />
        )}
      </svg>
      <span>{locked ? lockedLabel : unlockedLabel}</span>
    </button>
  );
}

export interface SharedPhonePrivacyCardProps {
  locked: boolean;
  title: string;
  description: string;
  toggleLabel: string;
  onToggle: (triggerEl: HTMLElement | null) => void;
}

export function SharedPhonePrivacyCard({
  locked,
  title,
  description,
  toggleLabel,
  onToggle,
}: SharedPhonePrivacyCardProps) {
  const titleId = useId();
  return (
    <section
      className="card privacy-toggle-card"
      aria-labelledby={titleId}
    >
      <div className="privacy-toggle-copy">
        <h2 id={titleId} className="privacy-toggle-title">
          {title}
        </h2>
        <p className="muted">{description}</p>
      </div>
      <button
        type="button"
        id="privacy-switch-btn"
        role="switch"
        aria-checked={locked}
        aria-label={toggleLabel}
        className={`privacy-switch ${locked ? "checked" : ""}`}
        onClick={(e) => onToggle(e.currentTarget)}
      >
        <span className="privacy-switch-track" aria-hidden="true">
          <span className="privacy-switch-thumb" />
        </span>
      </button>
    </section>
  );
}

export interface PrivacyMaskedPanelProps {
  title: string;
  description: string;
  unlockLabel: string;
  onRequestUnlock: (triggerEl: HTMLElement | null) => void;
}

export function PrivacyMaskedPanel({
  title,
  description,
  unlockLabel,
  onRequestUnlock,
}: PrivacyMaskedPanelProps) {
  return (
    <div className="card privacy-masked-card" data-testid="privacy-masked-panel">
      <div className="privacy-masked-head">
        <svg
          width="22"
          height="22"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
          <path d="M7 11V7a5 5 0 0 1 10 0v4" />
        </svg>
        <h2>{title}</h2>
      </div>
      <p className="muted">{description}</p>
      <div className="btn-row">
        <button
          type="button"
          className="btn"
          onClick={(e) => onRequestUnlock(e.currentTarget)}
        >
          {unlockLabel}
        </button>
      </div>
    </div>
  );
}

export interface StepUpUnlockDialogProps {
  open: boolean;
  title: string;
  description: string;
  pinLabel: string;
  pinPlaceholder: string;
  pinHint: string;
  pinErrorText: string;
  confirmLabel: string;
  cancelLabel: string;
  returnFocusTo?: HTMLElement | null;
  onUnlock: () => void;
  onCancel: () => void;
}

export function StepUpUnlockDialog({
  open,
  title,
  description,
  pinLabel,
  pinPlaceholder,
  pinHint,
  pinErrorText,
  confirmLabel,
  cancelLabel,
  returnFocusTo,
  onUnlock,
  onCancel,
}: StepUpUnlockDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const returnFocusToRef = useRef<HTMLElement | null | undefined>(returnFocusTo);
  returnFocusToRef.current = returnFocusTo;

  const [pin, setPin] = useState("");
  const [pinError, setPinError] = useState<string | null>(null);

  const titleId = useId();
  const descId = useId();
  const inputId = useId();
  const errorId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open) {
      setPin("");
      setPinError(null);
      if (!dialog.open) {
        const activeEl =
          document.activeElement instanceof HTMLElement
            ? document.activeElement
            : null;
        previousFocusRef.current = returnFocusToRef.current ?? activeEl;
        dialog.showModal();
        inputRef.current?.focus();
      }
    } else if (dialog.open) {
      dialog.close();
      const target = previousFocusRef.current;
      previousFocusRef.current = null;
      if (target && target.isConnected) {
        target.focus();
      }
    }
  }, [open]);

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (pin.trim() !== PILOT_STEP_UP_PIN) {
      setPinError(pinErrorText);
      inputRef.current?.focus();
      return;
    }
    setPin("");
    setPinError(null);
    onUnlock();
  }

  return (
    <dialog
      ref={dialogRef}
      className="confirm-dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={descId}
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
      onClick={(event) => {
        if (event.target === dialogRef.current) {
          onCancel();
        }
      }}
    >
      <form className="confirm-dialog-panel" onSubmit={handleSubmit}>
        <h2 id={titleId} className="confirm-dialog-title">
          {title}
        </h2>
        <p id={descId} className="confirm-dialog-desc">
          {description}
        </p>
        <div className="field">
          <label htmlFor={inputId}>{pinLabel}</label>
          <input
            ref={inputRef}
            id={inputId}
            type="password"
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={4}
            placeholder={pinPlaceholder}
            value={pin}
            aria-invalid={pinError ? "true" : undefined}
            aria-describedby={pinError ? errorId : undefined}
            onChange={(e) => {
              setPin(e.target.value);
              if (pinError) setPinError(null);
            }}
          />
          <p className="muted" style={{ margin: "4px 0 0 0" }}>
            {pinHint}
          </p>
          {pinError && (
            <p id={errorId} className="field-error" style={{ marginLeft: 0 }}>
              {pinError}
            </p>
          )}
        </div>
        <div className="confirm-dialog-actions">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={onCancel}
          >
            {cancelLabel}
          </button>
          <button type="submit" className="btn">
            {confirmLabel}
          </button>
        </div>
      </form>
    </dialog>
  );
}
