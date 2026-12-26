"use client";

import React, { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import { useParams } from "next/navigation";
import { apiClient } from "@/lib/api/client";
import type { SeedCheck } from "@/lib/api/generated";
import { useI18n } from "@/lib/i18n";
import { useAppSession } from "@/components/AppProviders";
import { EvidenceCard, OfflineNotice, RiskBanner, SupportButton } from "@/components";

const MediaUpload = dynamic(
  () => import("@/components/MediaUpload").then((m) => m.MediaUpload),
  { ssr: false }
);

export default function FarmerSeedPage() {
  const params = useParams<{ id: string }>();
  const seedId = params?.id ?? "seed_demo_001";
  const { t } = useI18n();
  const { isOffline } = useAppSession();
  const [check, setCheck] = useState<SeedCheck | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    void apiClient.getSeedCheck(seedId).then(setCheck);
  }, [seedId]);

  const handleManualReview = async () => {
    if (!check) return;
    if (isOffline) {
      setNotice(t("error.network"));
      return;
    }
    const updated = await apiClient.requestSeedReview(check.seed_id, `seed-review-${check.seed_id}`);
    setCheck(updated);
    setNotice("Manual verification queued. Label match never guarantees physical seed authenticity.");
  };

  if (!check) return <p className="card">{t("common.loading")}</p>;

  return (
    <>
      <OfflineNotice />
      <header>
        <h1>Seed lot check</h1>
        <p className="muted">Label evidence only — never a physical authenticity guarantee.</p>
      </header>

      <EvidenceCard
        title={`Seed lot · ${check.lot_label}`}
        status={check.status}
        source={check.source_label}
        observedAt={check.attempted_at}
        scope={`Variety: ${check.variety_label}`}
        rows={[
          { label: "Lot (label)", value: check.lot_label },
          { label: "Declared germination", value: `${check.germination_percent}% (label only)` },
          { label: "Authoritative match", value: check.authoritative_match ? "Matched" : "Not verified" },
          { label: "Physical authenticity", value: check.physical_authenticity },
        ]}
        note="QR codes are parsed as data only; untrusted URLs inside QR payloads are never executed."
      />

      <RiskBanner
        title="Authorized registry unavailable"
        detail="No live lookup was performed. Request manual FPO verification if needed."
      />

      <button
        type="button"
        className="btn btn-full"
        disabled={check.status === "MANUAL_PENDING"}
        onClick={handleManualReview}
      >
        {check.status === "MANUAL_PENDING" ? "Manual review pending" : "Request manual verification"}
      </button>

      {notice && (
        <div className="banner banner-info" role="status">
          <strong>{notice}</strong>
        </div>
      )}

      <MediaUpload />
      <SupportButton />
    </>
  );
}
