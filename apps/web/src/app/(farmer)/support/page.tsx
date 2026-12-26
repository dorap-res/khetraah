"use client";

import React, { useEffect, useState } from "react";
import { apiClient } from "@/lib/api/client";
import type { SupportCase } from "@/lib/api/generated";
import { useI18n } from "@/lib/i18n";
import { useAppSession } from "@/components/AppProviders";
import { saveOfflineDraft } from "@/lib/offline/outbox";
import { OfflineNotice } from "@/components";

export default function FarmerSupportPage() {
  const { t, statusLabel } = useI18n();
  const { isOffline, refreshDrafts } = useAppSession();
  const [cases, setCases] = useState<SupportCase[]>([]);
  const [subject, setSubject] = useState("");
  const [summary, setSummary] = useState("");
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    void apiClient.listSupportCases().then((res) => setCases(res.items));
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subject.trim() || !summary.trim()) return;
    const idemKey = `support-${Date.now()}`;

    if (isOffline) {
      await saveOfflineDraft({
        id: `draft-support-${Date.now()}`,
        kind: "SUPPORT_TICKET_DRAFT",
        targetPath: "/support",
        idempotencyKey: idemKey,
        payload: { subject: subject.trim(), summary: summary.trim() },
      });
      await refreshDrafts();
      setNotice(t("error.network"));
      return;
    }

    const created = await apiClient.createSupportCase(
      { subject: subject.trim(), summary: summary.trim() },
      idemKey
    );
    setCases((prev) => [created, ...prev]);
    setSubject("");
    setSummary("");
    setNotice(`Support case ${created.case_id} created.`);
  };

  return (
    <>
      <OfflineNotice />
      <header>
        <h1>{t("support.title")}</h1>
        <p className="muted">Human coordinator support for disrupted jobs, evidence checks, or grievances.</p>
      </header>

      <form className="card" onSubmit={handleSubmit}>
        <div className="field">
          <label htmlFor="support-subject">{t("support.subjectLabel")}</label>
          <input
            id="support-subject"
            value={subject}
            onChange={(e) => setSubject(e.target.value)}
            required
          />
        </div>
        <div className="field">
          <label htmlFor="support-summary">{t("support.summaryLabel")}</label>
          <textarea
            id="support-summary"
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            required
          />
        </div>
        <button type="submit" className="btn btn-full">
          {isOffline ? t("quote.saveOfflineDraft") : t("common.submit")}
        </button>
      </form>

      {notice && (
        <div className="banner banner-info" role="status">
          <strong>{notice}</strong>
        </div>
      )}

      <section aria-label="Open support cases" className="grid-cards">
        {cases.map((c) => (
          <article key={c.case_id} className="card">
            <div className="card-header">
              <h3>
                {c.case_id} · {c.subject}
              </h3>
              <span className="badge badge-info">{statusLabel(c.status)}</span>
            </div>
            <p className="muted">{c.summary}</p>
          </article>
        ))}
      </section>
    </>
  );
}
