"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useI18n } from "@/lib/i18n";
import { SUPPORTED_LOCALES, type Locale } from "@/lib/i18n/types";
import { useAppSession } from "./AppProviders";

export type AppRole = "farmer" | "partner" | "ops";

const ROLE_LINKS: Record<AppRole, Array<{ href: string; key: Parameters<ReturnType<typeof useI18n>["t"]>[0] }>> = {
  farmer: [
    { href: "/start", key: "nav.farmer.start" },
    { href: "/home", key: "nav.farmer.home" },
    { href: "/plan", key: "nav.farmer.plan" },
    { href: "/assistant", key: "nav.farmer.assistant" },
    { href: "/support", key: "nav.farmer.support" },
    { href: "/profile", key: "nav.farmer.profile" },
  ],
  partner: [
    { href: "/inbox", key: "nav.partner.inbox" },
    { href: "/calendar", key: "nav.partner.calendar" },
    { href: "/fleet", key: "nav.partner.fleet" },
    { href: "/crew", key: "nav.partner.crew" },
    { href: "/intake", key: "nav.partner.intake" },
    { href: "/records", key: "nav.partner.records" },
  ],
  ops: [
    { href: "/queue", key: "nav.ops.queue" },
    { href: "/case", key: "nav.ops.case" },
    { href: "/verification", key: "nav.ops.verification" },
    { href: "/review", key: "nav.ops.review" },
    { href: "/disputes", key: "nav.ops.disputes" },
    { href: "/reconciliation", key: "nav.ops.reconciliation" },
    { href: "/audit", key: "nav.ops.audit" },
    { href: "/settings", key: "nav.ops.settings" },
  ],
};

const LOCALE_LABELS: Record<Locale, string> = {
  en: "English",
  hi: "हिन्दी",
  mr: "मराठी",
};

export function AppNav({ role }: { role: AppRole }) {
  const pathname = usePathname();
  const { locale, setLocale, t } = useI18n();
  const { isOffline, toggleSimulatedOffline } = useAppSession();

  return (
    <header className="topbar">
      <div className="topbar-inner">
        <Link href="/home" className="brand" aria-label={t("app.name")}>
          <span className="brand-mark" aria-hidden="true">
            K
          </span>
          <span className="brand-text">
            <span className="brand-title">{t("app.name")}</span>
            <span className="brand-sub">{t("app.tagline")}</span>
          </span>
        </Link>

        <div className="topbar-controls">
          <div className="role-switcher" role="navigation" aria-label="Role navigation">
            <Link href="/home" className={`role-link ${role === "farmer" ? "active" : ""}`}>
              {t("role.farmer")}
            </Link>
            <Link href="/inbox" className={`role-link ${role === "partner" ? "active" : ""}`}>
              {t("role.partner")}
            </Link>
            <Link href="/queue" className={`role-link ${role === "ops" ? "active" : ""}`}>
              {t("role.ops")}
            </Link>
          </div>

          <div className="field" style={{ flexDirection: "row", alignItems: "center" }}>
            <label htmlFor="locale-switcher" className="muted" style={{ whiteSpace: "nowrap" }}>
              {t("common.language")}
            </label>
            <select
              id="locale-switcher"
              aria-label={t("common.language")}
              value={locale}
              onChange={(e) => setLocale(e.target.value as Locale)}
              style={{ width: "auto", minWidth: "110px" }}
            >
              {SUPPORTED_LOCALES.map((loc) => (
                <option key={loc} value={loc}>
                  {LOCALE_LABELS[loc]}
                </option>
              ))}
            </select>
          </div>

          <button
            type="button"
            className="btn btn-secondary"
            onClick={toggleSimulatedOffline}
            aria-pressed={isOffline}
          >
            {isOffline ? t("offline.toggleRestore") : t("offline.toggleSimulate")}
          </button>
        </div>
      </div>

      <div className="shell" style={{ paddingBottom: 0 }}>
        <nav className="app-nav" aria-label={`${role} section navigation`}>
          {ROLE_LINKS[role].map((item) => {
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`nav-link ${active ? "active" : ""}`}
                aria-current={active ? "page" : undefined}
              >
                {t(item.key)}
              </Link>
            );
          })}
        </nav>
        <p className="muted" style={{ fontSize: "0.8rem" }}>
          {t("app.authBoundaryNote")}
        </p>
      </div>
    </header>
  );
}
