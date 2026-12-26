"use client";

import React from "react";
import { useI18n } from "@/lib/i18n";
import { useAppSession } from "@/components/AppProviders";
import { OfflineNotice } from "@/components";

export default function OpsSettingsPage() {
  const { t } = useI18n();
  const { handleLogout, logoutMessage } = useAppSession();

  return (
    <>
      <OfflineNotice />
      <header>
        <h1>{t("nav.ops.settings")}</h1>
        <p className="muted">Capability gates, approved adapters, and operator session controls.</p>
      </header>

      <section className="card">
        <h2>Production capability gates</h2>
        <div className="kv-row">
          <span className="kv-key">Synthetic sandbox fixtures</span>
          <span className="kv-val">Refused in production</span>
        </div>
        <div className="kv-row">
          <span className="kv-key">WhatsApp / Arattai outbound</span>
          <span className="kv-val">Closed (PWA fallback active)</span>
        </div>
        <div className="kv-row">
          <span className="kv-key">Regulated lender referral connector</span>
          <span className="kv-val">Closed pending legal &amp; RBI signoff</span>
        </div>
      </section>

      <section className="card">
        <button type="button" className="btn btn-danger btn-full" onClick={() => void handleLogout()}>
          {t("common.logout")}
        </button>
        {logoutMessage && (
          <div className="banner banner-info" role="status">
            <strong>{t("common.logoutCleared")}</strong>
          </div>
        )}
      </section>
    </>
  );
}
