"use client";

import React from "react";
import Link from "next/link";
import { useI18n } from "@/lib/i18n";
import { EvidenceCard } from "./EvidenceCard";
import type { OpsCaseItem } from "@/lib/api/generated";

export function CaseQueue({ items }: { items: OpsCaseItem[] }) {
  const { t } = useI18n();

  return (
    <section aria-label={t("ops.queueTitle")} className="grid-cards">
      {items.map((item) => (
        <div key={item.case_id} style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
          <EvidenceCard
            title={`${item.case_id} · ${item.title}`}
            status={item.status}
            source={item.source_label}
            observedAt={item.observed_at}
            scope={`${item.category} · SLA ${item.sla_label}`}
            rows={[{ label: "Severity", value: item.severity }]}
            note={item.evidence_summary}
          />
          <Link href={`/review?caseId=${encodeURIComponent(item.case_id)}`} className="btn btn-secondary btn-full">
            {t("ops.reviewFormTitle")}
          </Link>
        </div>
      ))}
    </section>
  );
}
