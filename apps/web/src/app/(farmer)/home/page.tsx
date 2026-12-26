"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { apiClient } from "@/lib/api/client";
import type { Plot, WorkPlan } from "@/lib/api/generated";
import { useI18n } from "@/lib/i18n";
import {
  OfflineNotice,
  PlanSummary,
  PlotSelector,
  RiskBanner,
  SupportButton,
  TaskRow,
} from "@/components";

export default function FarmerHomePage() {
  const { t } = useI18n();
  const [plots, setPlots] = useState<Plot[]>([]);
  const [selectedPlotId, setSelectedPlotId] = useState("east_field_demo");
  const [plan, setPlan] = useState<WorkPlan | null>(null);

  useEffect(() => {
    void apiClient.listPlots().then((res) => setPlots(res.items));
    void apiClient.getPlan("plan_demo_001").then(setPlan);
  }, []);

  const nextRiskTask = plan?.tasks.find((task) => task.risk !== "NONE");

  return (
    <>
      <OfflineNotice />

      <header>
        <h1>{t("home.greeting")}</h1>
        <p className="muted">{t("home.subtitle")}</p>
      </header>

      {plots.length > 0 && (
        <PlotSelector
          plots={plots}
          selectedPlotId={selectedPlotId}
          onSelectPlot={setSelectedPlotId}
        />
      )}

      {nextRiskTask && (
        <RiskBanner
          title={nextRiskTask.title}
          detail={nextRiskTask.detail}
          severity={nextRiskTask.state === "CANCELLED" ? "error" : "warn"}
          actionLabel={t("quote.title")}
          actionHref={nextRiskTask.href}
        />
      )}

      {plan ? <PlanSummary plan={plan} /> : <p className="card">{t("common.loading")}</p>}

      <Link href="/assistant" className="btn btn-full">
        {t("home.speakOrType")}
      </Link>

      {plan && plan.tasks[0] && (
        <section style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
          <div className="card-header">
            <h2>{t("nav.farmer.plan")}</h2>
            <Link href="/plan" className="btn btn-secondary">
              {t("common.openDetail")}
            </Link>
          </div>
          <TaskRow task={plan.tasks[0]} />
        </section>
      )}

      <section aria-label={t("home.servicesTitle")}>
        <h2 style={{ marginBottom: "8px" }}>{t("home.servicesTitle")}</h2>
        <div className="grid-cards">
          <Link href="/quotes/quote_machine_b" className="card" style={{ textDecoration: "none" }}>
            <h3>Machine rental</h3>
            <p className="muted">Review replacement quote &amp; terms</p>
          </Link>
          <Link href="/requests/req_labour_001" className="card" style={{ textDecoration: "none" }}>
            <h3>Farm labour</h3>
            <p className="muted">Crew capacity, shift &amp; attendance</p>
          </Link>
          <Link href="/soil/soil_demo_001" className="card" style={{ textDecoration: "none" }}>
            <h3>Soil card</h3>
            <p className="muted">Evidence review before input purchase</p>
          </Link>
          <Link href="/seed/seed_demo_001" className="card" style={{ textDecoration: "none" }}>
            <h3>Seed check</h3>
            <p className="muted">Lot label &amp; authorized registry status</p>
          </Link>
          <Link href="/warehouse/wh_demo_001" className="card" style={{ textDecoration: "none" }}>
            <h3>Warehouse intake</h3>
            <p className="muted">Capacity inquiry &amp; official receipt</p>
          </Link>
          <Link href="/finance/fin_demo_001" className="card" style={{ textDecoration: "none" }}>
            <h3>Finance referral</h3>
            <p className="muted">Regulated partner gate &amp; KFS terms</p>
          </Link>
        </div>
      </section>

      <SupportButton />
    </>
  );
}
