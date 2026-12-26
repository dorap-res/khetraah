"use client";

import React, { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { useParams } from "next/navigation";
import { apiClient } from "@/lib/api/client";
import type { SoilReport } from "@/lib/api/generated";
import { useI18n } from "@/lib/i18n";
import { useAppSession } from "@/components/AppProviders";
import { EvidenceCard, OfflineNotice, RiskBanner, SupportButton } from "@/components";

const MediaUpload = dynamic(
  () => import("@/components/MediaUpload").then((m) => m.MediaUpload),
  { ssr: false }
);

export default function FarmerSoilPage() {
  const params = useParams<{ id: string }>();
  const soilId = params?.id ?? "soil_demo_001";
  const { t } = useI18n();
  const { isOffline } = useAppSession();
  const [report, setReport] = useState<SoilReport | null>(null);
  const [plotSelection, setPlotSelection] = useState("East field");
  const [unitNote, setUnitNote] = useState("");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    void apiClient.getSoilReport(soilId).then((r) => {
      setReport(r);
      setPlotSelection(r.plot_label);
    });
  }, [soilId]);

  const handleSubmitReview = async () => {
    if (!report) return;
    if (isOffline) {
      setStatusMsg(t("error.network"));
      return;
    }
    const updated = await apiClient.submitSoilReview(
      report.soil_id,
      { plot_label: plotSelection, phosphorus_unit_note: unitNote || "Unit verified from card" },
      `soil-review-${report.soil_id}`
    );
    setReport(updated);
    setStatusMsg("Submitted for qualified adviser review. No dosage is auto-released.");
  };

  if (!report) return <p className="card">{t("common.loading")}</p>;

  return (
    <>
      <OfflineNotice />
      <header>
        <h1>Soil card evidence</h1>
        <p className="muted">Plot: {report.plot_label} · Crop: {report.crop_declared}</p>
      </header>

      <EvidenceCard
        title={`Soil report · ${report.soil_id}`}
        status={report.status}
        source={report.source_label}
        observedAt={report.observed_at}
        scope={`${report.plot_label} · ${report.crop_declared}`}
        rows={[
          { label: "Sample date", value: report.sample_date },
          { label: "Nitrogen", value: report.nitrogen_qualifier },
          { label: "Phosphorus", value: `${report.phosphorus_literal} (${report.phosphorus_unit})` },
          { label: "Dose released", value: report.dose_released ? "Yes" : "No (blocked until qualified review)" },
        ]}
        note="A model must never infer an unclear measurement unit or issue an unverified fertilizer dosage."
      />

      {report.status === "NEEDS_CORRECTION" && (
        <section className="card">
          <RiskBanner
            title="Unclear phosphorus unit"
            detail="Confirm the plot and submit this card to a qualified adviser."
          />
          <div className="field">
            <label htmlFor="soil-plot-select">Confirm plot</label>
            <select
              id="soil-plot-select"
              value={plotSelection}
              onChange={(e) => setPlotSelection(e.target.value)}
            >
              <option value="East field">East field</option>
              <option value="West field">West field</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="soil-unit-note">Clarification note (optional)</label>
            <input
              id="soil-unit-note"
              value={unitNote}
              onChange={(e) => setUnitNote(e.target.value)}
              placeholder="e.g. Lab card says kg/ha"
            />
          </div>
          <button type="button" className="btn btn-full" onClick={handleSubmitReview}>
            Request qualified adviser review
          </button>
        </section>
      )}

      {statusMsg && (
        <div className="banner banner-info" role="status">
          <strong>{statusMsg}</strong>
        </div>
      )}

      <MediaUpload />
      <SupportButton />
    </>
  );
}
