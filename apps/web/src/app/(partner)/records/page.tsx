"use client";

import React, { useEffect, useState } from "react";
import { apiClient } from "@/lib/api/client";
import type { PartnerInbox } from "@/lib/api/generated";
import { formatPaise } from "@/lib/format/money";
import { useI18n } from "@/lib/i18n";
import { MeterAttendanceReview, OfflineNotice } from "@/components";

export default function PartnerRecordsPage() {
  const { locale, t, statusLabel } = useI18n();
  const [inbox, setInbox] = useState<PartnerInbox | null>(null);

  useEffect(() => {
    void apiClient.getPartnerInbox().then(setInbox);
  }, []);

  return (
    <>
      <OfflineNotice />
      <header>
        <h1>{t("nav.partner.records")}</h1>
        <p className="muted">Completed work evidence, meter/attendance acknowledgements, and settlement ledger status.</p>
      </header>

      <section className="grid-cards">
        {inbox?.jobs.map((job) => (
          <article key={job.booking_id} className="card">
            <div className="card-header">
              <h3>{job.asset_or_crew}</h3>
              <span className="badge badge-info">{statusLabel(job.status)}</span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Booking ID</span>
              <span className="kv-val">{job.booking_id}</span>
            </div>
            <div className="kv-row">
              <span className="kv-key">Agreed estimate</span>
              <span className="kv-val money">{formatPaise(job.amount_paise, locale)}</span>
            </div>
          </article>
        ))}
      </section>

      <MeterAttendanceReview
        mode="METER"
        estimatedLabel="2 hours · ₹2,700 estimated"
        actualLabel="Pending two-party acknowledgement"
      />
    </>
  );
}
