"use client";

import React from "react";
import { useI18n } from "@/lib/i18n";

interface ConsentPanelProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  onSubmit: () => void;
  submitLabel: string;
  disabled?: boolean;
  error?: string | null;
}

export function ConsentPanel({
  checked,
  onChange,
  onSubmit,
  submitLabel,
  disabled,
  error,
}: ConsentPanelProps) {
  const { t } = useI18n();

  return (
    <section className="card" aria-label={t("consent.title")}>
      <h3>{t("consent.title")}</h3>
      <label className="check-label">
        <input
          type="checkbox"
          checked={checked}
          onChange={(e) => onChange(e.target.checked)}
        />
        <span>{t("consent.checkboxLabel")}</span>
      </label>
      {error && (
        <p role="alert" style={{ color: "var(--red)", fontSize: "0.88rem" }}>
          {error}
        </p>
      )}
      <button
        type="button"
        className="btn btn-full"
        disabled={disabled || !checked}
        onClick={onSubmit}
      >
        {submitLabel}
      </button>
    </section>
  );
}
