'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { apiClient, type WorkPlan } from '@/lib/api/generated';
import { useI18n } from '@/lib/i18n/context';
import { PlanSummary, PlotSelector, RiskBanner, TaskRow } from '@/components/farmer';

export default function FarmerHomePage() {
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

  const services = [
    { href: '/quotes/q_machine_2', title: t('home.serviceMachine'), sub: t('home.serviceMachineSub') },
    { href: '/requests/br_labour_01', title: t('home.serviceLabour'), sub: t('home.serviceLabourSub') },
    { href: '/soil/soil_demo_01', title: t('home.serviceSoil'), sub: t('home.serviceSoilSub') },
    { href: '/seed/seed_demo_01', title: t('home.serviceSeed'), sub: t('home.serviceSeedSub') },
    { href: '/warehouse/wh_demo_01', title: t('home.serviceWarehouse'), sub: t('home.serviceWarehouseSub') },
    { href: '/finance/fin_demo_01', title: t('home.serviceFinance'), sub: t('home.serviceFinanceSub') },
  ];

  const primaryTask = plan?.tasks[0];

  return (
    <>
      {plan ? (
        <PlotSelector plots={[plan.plot]} selectedPlotId={plan.plot.id} />
      ) : null}

      <div>
        <h1 className="kr-h1">{t('home.greeting', { name: 'Farmer A' })}</h1>
        <p className="kr-muted">{t('home.subtitle')}</p>
      </div>

      {plan?.tasks.some((task) => task.risk === 'SUPPLY_RISK') ? (
        <RiskBanner
          title={t('plan.riskBreakdownTitle')}
          body={t('plan.riskBreakdownBody')}
          severity="warn"
          actionHref="/quotes/q_machine_2"
          actionLabel={t('quote.title')}
        />
      ) : null}

      {plan ? <PlanSummary plot={plan.plot} cost={plan.cost} /> : <p>{t('common.loading')}</p>}

      <Link href="/assistant" className="kr-voice-cta">
        <span aria-hidden="true">●</span>
        <span>{t('home.speakCta')}</span>
      </Link>

      {primaryTask ? (
        <section aria-label={t('home.nextActionTitle')}>
          <div className="kr-card-head" style={{ marginBottom: '6px' }}>
            <h2 className="kr-h2">{t('home.nextActionTitle')}</h2>
            <Link href="/plan" className="kr-btn kr-btn-link">
              {t('home.viewFullPlan')}
            </Link>
          </div>
          <TaskRow task={primaryTask} />
        </section>
      ) : null}

      <section aria-label={t('home.servicesTitle')}>
        <h2 className="kr-h2" style={{ marginBottom: '8px' }}>
          {t('home.servicesTitle')}
        </h2>
        <div className="kr-service-grid">
          {services.map((svc) => (
            <Link key={svc.href} href={svc.href} className="kr-service-card">
              <span>{svc.title}</span>
              <span className="kr-small">{svc.sub}</span>
            </Link>
          ))}
        </div>
      </section>
    </>
  );
}
