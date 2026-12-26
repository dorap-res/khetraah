"use client";

import React, { useState } from "react";
import { useI18n } from "@/lib/i18n";

interface MeterAttendanceReviewProps {
  mode: "METER" | "ATTENDANCE";
  estimatedLabel: string;
  actualLabel: string;
  varianceNote?: string;
}

export function MeterAttendanceReview({
  mode,
  estimatedLabel,
  actualLabel,
  varianceNote,
}: MeterAttendanceReviewProps) {
  const { t } = useI18n();
  const [acknowledged, setAcknowledged] = useState(false);

  return (
    <section className="card" aria-label={t("meter.title")}>
      <div className="card-header">
        <h3>{t("meter.title")}</h3>
        <span className="badge badge-info">{mode}</span>
      </div>
      <div className="kv-row">
        <span className="kv-key">{t("meter.estimatedLabel")}</span>
        <span className="kv-val">{estimatedLabel}</span>
      </div>
      <div className="kv-row">
        <span className="kv-key">{t("meter.actualLabel")}</span>
        <span className="kv-val">{actualLabel}</span>
      </div>
      {varianceNote && <p className="banner">{varianceNote}</p>}
      <p className="quiet-box">{t("meter.twoPartyRule")}</p>
      <label className="check-label">
        <input
          type="checkbox"
          checked={acknowledged}
          onChange={(e) => setAcknowledged(e.target.checked)}
        />
        <span>Acknowledge actual recorded work (farmer / partner two-party review)</span>
      </label>
    </section>
  );
}

export function MeterReview(props: Omit<MeterAttendanceReviewProps, "mode">) {
  return <MeterAttendanceReview {...props} mode="METER" />;
}

export function AttendanceReview(props: Omit<MeterAttendanceReviewProps, "mode">) {
  return <MeterAttendanceReview {...props} mode="ATTENDANCE" />;
}
