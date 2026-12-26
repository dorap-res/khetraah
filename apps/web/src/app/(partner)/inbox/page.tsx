"use client";

import React, { useEffect, useState } from "react";
import { apiClient } from "@/lib/api/client";
import type { PartnerInbox } from "@/lib/api/generated";
import { formatPaise } from "@/lib/format/money";
import { useI18n } from "@/lib/i18n";
import { useAppSession } from "@/components/AppProviders";
import { OfflineNotice } from "@/components";

export default function PartnerInboxPage() {
  const { locale, t, statusLabel } = useI18n();
  const { isOffline } = useAppSession();
  const [inbox, setInbox] = useState<PartnerInbox | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadInbox = () => {
    void apiClient.getPartnerInbox().then(setInbox);
  };

  useEffect(() => {
    loadInbox();
  }, []);

  const handleAccept = async (bookingId: string) => {
    if (isOffline) {
      setNotice(t("error.network"));
      return;
    }
    setBusyId(bookingId);
    setNotice(null);
    try {
      await apiClient.acceptBooking(bookingId, `partner-accept-${bookingId}`);
      loadInbox();
      setNotice(`Accepted booking ${bookingId}. Rust verified provider object permission.`);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <>
      <OfflineNotice />
      <header>
        <h1>{t("partner.inboxTitle")}</h1>
        <p className="muted">Accept held bookings and manage assigned work. Rust verifies object-level permissions on every action.</p>
      </header>

      {notice && (
        <div className="banner banner-info" role="status">
          <strong>{notice}</strong>
        </div>
      )}

      {inbox ? (
        <>
          <section className="grid-metrics" aria-label="Partner metrics">
            <div className="metric-box">
              <strong>{inbox.awaiting_count}</strong>
              <span className="muted">{t("status.AWAITING_PROVIDER")}</span>
            </div>
            <div className="metric-box">
              <strong>{inbox.confirmed_count}</strong>
              <span className="muted">{t("status.CONFIRMED")}</span>
            </div>
            <div className="metric-box">
              <strong>{inbox.disruptions_count}</strong>
              <span className="muted">{t("risk.SUPPLY_RISK")}</span>
            </div>
          </section>

          <section className="grid-cards" aria-label="Incoming jobs">
            {inbox.jobs.map((job) => (
              <article key={job.booking_id} className="card">
                <div className="card-header">
                  <div>
                    <h3>{job.asset_or_crew}</h3>
                    <p className="muted">{job.window_label}</p>
                  </div>
                  <span className={`badge ${job.can_accept ? "badge-warn" : ""}`}>
                    {statusLabel(job.status)}
                  </span>
                </div>
                <div className="kv-row">
                  <span className="kv-key">Location</span>
                  <span className="kv-val">{job.village_label}</span>
                </div>
                <div className="kv-row">
                  <span className="kv-key">Estimate</span>
                  <span className="kv-val money">{formatPaise(job.amount_paise, locale)}</span>
                </div>
                {job.can_accept && (
                  <button
                    type="button"
                    className="btn btn-full"
                    disabled={busyId === job.booking_id}
                    onClick={() => void handleAccept(job.booking_id)}
                  >
                    {t("partner.acceptJob")}
                  </button>
                )}
              </article>
            ))}
          </section>
        </>
      ) : (
        <p className="card">{t("common.loading")}</p>
      )}
    </>
  );
}
