"use client";
import { useLocale } from "@/lib/i18n/LocaleProvider";

import { useEffect, useId, useRef } from "react";

export interface ConfirmActionDetail {
  label: string;
  value: string;
}

export interface ConfirmActionDialogProps {
  children?: React.ReactNode;
  open: boolean;
  title: string;
  description: string;
  details?: ReadonlyArray<ConfirmActionDetail>;
  confirmLabel: string;
  cancelLabel: string;
  variant?: "danger" | "primary";
  pending?: boolean;
  disabled?: boolean;
  returnFocusTo?: HTMLElement | null;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
}

const FOCUSABLE_SELECTOR = [
  "button:not([disabled])",
  "[href]",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(", ");

export function ConfirmActionDialog({
  children,
  open,
  title,
  description,
  details,
  confirmLabel,
  cancelLabel,
  variant = "danger",
  pending = false,
  disabled = false,
  returnFocusTo,
  onConfirm,
  onCancel,
}: ConfirmActionDialogProps) {
  const { t } = useLocale();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const cancelButtonRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const returnFocusToRef = useRef<HTMLElement | null | undefined>(
    returnFocusTo,
  );
  returnFocusToRef.current = returnFocusTo;

  const titleId = useId();
  const descriptionId = useId();

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }

    if (open) {
      if (!dialog.open) {
        const activeEl =
          document.activeElement instanceof HTMLElement
            ? document.activeElement
            : null;
        previousFocusRef.current = returnFocusToRef.current ?? activeEl;
        dialog.showModal();
        cancelButtonRef.current?.focus();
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

  function handleKeyDown(event: React.KeyboardEvent<HTMLDialogElement>) {
    if (event.key !== "Tab") {
      return;
    }
    const dialog = dialogRef.current;
    if (!dialog) {
      return;
    }
    const focusables = Array.from(
      dialog.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR),
    );
    if (focusables.length === 0) {
      event.preventDefault();
      return;
    }
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement;

    if (event.shiftKey) {
      if (active === first || !dialog.contains(active)) {
        event.preventDefault();
        last.focus();
      }
    } else if (active === last || !dialog.contains(active)) {
      event.preventDefault();
      first.focus();
    }
  }

  return (
    <dialog
      ref={dialogRef}
      className="confirm-dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      onCancel={(event) => {
        event.preventDefault();
        if (!pending) {
          onCancel();
        }
      }}
      onClick={(event) => {
        if (!pending && event.target === dialogRef.current) {
          onCancel();
        }
      }}
      onKeyDown={handleKeyDown}
    >
      <div className="confirm-dialog-panel">
        <h2 id={titleId} className="confirm-dialog-title">
          {title}
        </h2>
        <div id={descriptionId} className="confirm-dialog-body">
          <p className="confirm-dialog-desc">{description}</p>
          {details && details.length > 0 && (
            <dl className="confirm-dialog-details">
              {details.map((item) => (
                <div key={item.label} className="confirm-dialog-detail-row">
                  <dt>{item.label}</dt>
                  <dd>{item.value}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
        {children}
        <div className="confirm-dialog-actions">
          <button
            ref={cancelButtonRef}
            type="button"
            className="btn btn-secondary"
            onClick={onCancel}
            disabled={pending}
          >
            {cancelLabel}
          </button>
          <button
            type="button"
            className={`btn ${variant === "danger" ? "btn-danger" : ""}`}
            onClick={() => void onConfirm()}
            disabled={pending || disabled}
            aria-busy={pending}
          >
            {pending ? t.dialog.processing : confirmLabel}
          </button>
        </div>
      </div>
    </dialog>
  );
}
