"use client";

import React from "react";
import Link from "next/link";
import { useI18n } from "@/lib/i18n";
import { OfflineNotice } from "@/components/OfflineNotice";
import { SupportButton } from "@/components/SupportButton";

export default function FarmerStartPage() {
  const { t } = useI18n();

  return (
    <>
      <OfflineNotice />
      <section className="hero">
        <span className="badge badge-warn" style={{ alignSelf: "flex-start" }}>
          {t("app.sandboxBadge")}
        </span>
        <h1>{t("app.name")} — {t("app.tagline")}</h1>
        <p className="hero-muted">{t("home.subtitle")}</p>
        <div className="btn-row">
          <Link href="/home" className="btn btn-secondary">
            {t("nav.farmer.home")}
          </Link>
          <Link href="/plan" className="btn btn-secondary">
            {t("nav.farmer.plan")}
          </Link>
          <Link href="/assistant" className="btn btn-secondary">
            {t("nav.farmer.assistant")}
          </Link>
        </div>
      </section>

      <section className="grid-cards" aria-label="Role entry points">
        <article className="card">
          <h2>{t("role.farmer")}</h2>
          <p className="muted">
            Review plots, work plans, quotes, soil cards, seed checks, warehouse intake, and finance eligibility.
          </p>
          <Link href="/home" className="btn btn-full">
            {t("nav.farmer.home")}
          </Link>
        </article>

        <article className="card">
          <h2>{t("role.partner")}</h2>
          <p className="muted">
            Inspect incoming machinery and crew requests, accept held slots, and manage fleet/crew availability.
          </p>
          <Link href="/inbox" className="btn btn-secondary btn-full">
            {t("nav.partner.inbox")}
          </Link>
        </article>

        <article className="card">
          <h2>{t("role.ops")}</h2>
          <p className="muted">
            Triage exception queues, inspect EvidenceCard provenance, verify partners, and record audited decisions.
          </p>
          <Link href="/queue" className="btn btn-secondary btn-full">
            {t("nav.ops.queue")}
          </Link>
        </article>
      </section>

      <SupportButton />
    </>
  );
}
