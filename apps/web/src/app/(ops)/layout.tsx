"use client";

import React from "react";
import { AppNav } from "@/components/AppNav";
import { useI18n } from "@/lib/i18n";

export default function OpsLayout({ children }: { children: React.ReactNode }) {
  const { t } = useI18n();

  return (
    <>
      <AppNav role="ops" />
      <main id="main-content" className="shell">
        {children}
      </main>
      <footer className="footer">
        <span>{t("app.name")} · {t("role.ops")}</span>
        <span>{t("app.sandboxBadge")}</span>
      </footer>
    </>
  );
}
