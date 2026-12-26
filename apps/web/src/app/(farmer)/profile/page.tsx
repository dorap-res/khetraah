"use client";

import React, { useEffect, useState } from "react";
import { apiClient } from "@/lib/api/client";
import type { ActorProfile } from "@/lib/api/generated";
import { useI18n } from "@/lib/i18n";
import { useAppSession } from "@/components/AppProviders";
import { OfflineNotice } from "@/components";

export default function FarmerProfilePage() {
  const { t } = useI18n();
  const { handleLogout, logoutMessage } = useAppSession();
  const [me, setMe] = useState<ActorProfile | null>(null);

  useEffect(() => {
    void apiClient.getMe().then(setMe);
  }, []);

  return (
    <>
      <OfflineNotice />
      <header>
        <h1>{t("nav.farmer.profile")}</h1>
        <p className="muted">Shared-device privacy, verified identity linking, and local draft cleanup.</p>
      </header>

      {me ? (
        <section className="card">
          <div className="kv-row">
            <span className="kv-key">Display name</span>
            <span className="kv-val">{me.display_name}</span>
          </div>
          <div className="kv-row">
            <span className="kv-key">Role</span>
            <span className="kv-val">{me.role}</span>
          </div>
          <div className="kv-row">
            <span className="kv-key">Village</span>
            <span className="kv-val">{me.village_label}</span>
          </div>
          <div className="kv-row">
            <span className="kv-key">Verified identity</span>
            <span className="kv-val">{me.verified_identity ? "Verified" : "Unverified"}</span>
          </div>
        </section>
      ) : (
        <p className="card">{t("common.loading")}</p>
      )}

      <section className="card">
        <h2>Shared-phone safety</h2>
        <p className="quiet-box">
          Logging out revokes the active session and permanently clears all local IndexedDB drafts on this device.
        </p>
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
