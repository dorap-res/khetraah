'use client';

import React from 'react';
import Link from 'next/link';
import { PlanSummary, PlotSelector, RiskBanner, SupportButton, TaskRow } from '@/components';
import { formatDateTimeIST } from '@/i18n/format';
import { useLocale } from '@/i18n/LocaleContext';
import { useFixture } from '@/state/FixtureContext';

export default function FarmerHomePage() {
  const { locale, messages } = useLocale();
  const {
    plots,
    activePlot,
    setActivePlotId,
    scenario,
    machineState,
    forecastPaise,
    committedPaise,
    actualPaidPaise,
  } = useFixture();

  const machineStatusLabel =
    machineState === 'CANCELLED'
      ? messages.statusCancelledBreakdown
      : machineState === 'AWAITING_PROVIDER'
        ? messages.statusAwaitingProvider
        : machineState === 'COMPLETED'
          ? messages.statusCompleted
          : messages.statusConfirmed;

  return (
    <>
      <section>
        <h1>{messages.greeting}</h1>
        <p className="kr-muted">{messages.homeSubheading}</p>
      </section>

      <PlotSelector
        plots={plots}
        activePlotId={activePlot.id}
        onSelectPlot={setActivePlotId}
      />

      {scenario === 'breakdown' ? (
        <RiskBanner
          title={messages.riskMachineCancelledTitle}
          body={messages.riskMachineCancelledBody}
          severity="warn"
          actionLabel={messages.riskReviewReplacementCta}
          actionHref="/quotes/quote_machine_b"
        />
      ) : null}

      {scenario === 'replacement_requested' ? (
        <RiskBanner
          title={messages.riskAwaitingProviderTitle}
          body={messages.riskAwaitingProviderBody}
          severity="info"
        />
      ) : null}

      <PlanSummary
        plotLabel={activePlot.label}
        forecastPaise={forecastPaise}
        committedPaise={committedPaise}
        actualPaidPaise={actualPaidPaise}
        budgetPaise={activePlot.budgetPaise}
      />

      <Link href="/assistant" className="kr-btn kr-btn-primary kr-btn-full">
        <span aria-hidden="true">●</span>
        <span>{messages.speakOrTypeCta}</span>
      </Link>

      <section aria-labelledby="kr-next-action-heading">
        <div className="kr-card-header">
          <h2 id="kr-next-action-heading">{messages.nextActionHeading}</h2>
          <Link href="/plan" className="kr-btn kr-btn-secondary">
            {messages.viewFullPlan}
          </Link>
        </div>

        <TaskRow
          icon="⚙"
          title={messages.serviceMachine}
          statusLabel={machineStatusLabel}
          statusTone={machineState === 'CONFIRMED' || machineState === 'COMPLETED' ? 'ok' : 'warn'}
          windowLabel={formatDateTimeIST(
            scenario === 'initial' ? '2027-01-01T03:30:00Z' : '2027-01-01T07:30:00Z',
            locale,
          )}
          detail={
            scenario === 'breakdown'
              ? messages.riskMachineCancelledBody
              : `${activePlot.label} · Rotavator + operator`
          }
          actionLabel={
            scenario === 'breakdown'
              ? messages.riskReviewReplacementCta
              : messages.viewFullPlan
          }
          actionHref={scenario === 'breakdown' ? '/quotes/quote_machine_b' : '/requests/task_machine'}
        />
      </section>

      <section aria-labelledby="kr-services-heading">
        <h2 id="kr-services-heading">{messages.farmServicesHeading}</h2>
        <div className="kr-grid-2">
          <Link href="/requests/task_labour" className="kr-btn kr-btn-secondary">
            <span aria-hidden="true">♟</span>
            <span>{messages.serviceLabour}</span>
          </Link>
          <Link href="/quotes/quote_machine_b" className="kr-btn kr-btn-secondary">
            <span aria-hidden="true">⚙</span>
            <span>{messages.serviceMachine}</span>
          </Link>
          <Link href="/soil/soil_1" className="kr-btn kr-btn-secondary">
            <span aria-hidden="true">▧</span>
            <span>{messages.serviceSoil}</span>
          </Link>
          <Link href="/seed/seed_1" className="kr-btn kr-btn-secondary">
            <span aria-hidden="true">◇</span>
            <span>{messages.serviceSeed}</span>
          </Link>
          <Link href="/warehouse/wh_1" className="kr-btn kr-btn-secondary">
            <span aria-hidden="true">▥</span>
            <span>{messages.serviceWarehouse}</span>
          </Link>
          <Link href="/finance/fin_1" className="kr-btn kr-btn-secondary">
            <span aria-hidden="true">₹</span>
            <span>{messages.serviceFinance}</span>
          </Link>
        </div>
      </section>

      <SupportButton />
    </>
  );
}
