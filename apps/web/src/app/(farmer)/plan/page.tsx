'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { apiClient, type WorkPlan } from '@/lib/api/generated';
import { useI18n } from '@/lib/i18n/context';
import { PlanSummary, PlotSelector, RiskBanner, WorkTimeline } from '@/components/farmer';

export default function FarmerPlanPage() {
  const { t } = useI18n();
  const [plan, setPlan] = useState<WorkPlan | null>(null);

  useEffect(() => {
    let active = true;
    apiClient.getPlan('plan_demo_001').then((data) => {
      if (active) setPlan(data);
    });
    return () => {
      active = false;
    };
  }, []);

  return (
    <>
      {plan ? <PlotSelector plots={[plan.plot]} selectedPlotId={plan.plot.id} /> : null}

      <div>
        <h1 className="kr-h1">{t('plan.title')}</h1>
        <p className="kr-muted">{t('plan.subtitle')}</p>
      </div>

      {plan ? (
        <>
          <PlanSummary plot={plan.plot} cost={plan.cost} />

          {plan.tasks.some((task) => task.risk === 'PREDECESSOR_RISK') ? (
            <RiskBanner
              title={t('plan.riskBreakdownTitle')}
              body={t('plan.riskBreakdownBody')}
              severity="warn"
            />
          ) : null}

          <WorkTimeline tasks={plan.tasks} />

          <Link href="/assistant" className="kr-btn kr-btn-secondary kr-btn-full">
            {t('plan.addTask')}
          </Link>
        </>
      ) : (
        <p>{t('common.loading')}</p>
      )}
    </>
  );
}
