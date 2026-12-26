'use client';

import React from 'react';
import Link from 'next/link';
import { PlanSummary, RiskBanner, WorkTimeline } from '@/components';
import { formatDateTimeIST } from '@/i18n/format';
import { useLocale } from '@/i18n/LocaleContext';
import { useFixture } from '@/state/FixtureContext';

export default function FarmerPlanPage() {
  const { locale, messages } = useLocale();
  const {
    activePlot,
    scenario,
    machineState,
    soilState,
    forecastPaise,
    committedPaise,
    actualPaidPaise,
  } = useFixture();

  const machineStatus =
    machineState === 'CANCELLED'
      ? messages.statusCancelledBreakdown
      : machineState === 'AWAITING_PROVIDER'
        ? messages.statusAwaitingProvider
        : machineState === 'COMPLETED'
          ? messages.statusCompleted
          : messages.statusConfirmed;

  const soilStatus =
    soilState === 'APPROVED'
      ? messages.statusApproved
      : soilState === 'REVIEW_PENDING'
        ? messages.statusReviewPending
        : messages.statusNeedsCorrection;

  return (
    <>
      <h1>{messages.navPlan}</h1>

      <PlanSummary
        plotLabel={activePlot.label}
        forecastPaise={forecastPaise}
        committedPaise={committedPaise}
        actualPaidPaise={actualPaidPaise}
        budgetPaise={activePlot.budgetPaise}
      />

      {scenario === 'breakdown' ? (
        <RiskBanner
          title={messages.riskMachineCancelledTitle}
          body={messages.riskMachineCancelledBody}
          actionLabel={messages.riskReviewReplacementCta}
          actionHref="/quotes/quote_machine_b"
        />
      ) : null}

      <WorkTimeline
        heading={messages.workTimelineHeading}
        tasks={[
          {
            id: 'task_machine',
            icon: '⚙',
            title: messages.serviceMachine,
            statusLabel: machineStatus,
            statusTone: machineState === 'CONFIRMED' || machineState === 'COMPLETED' ? 'ok' : 'warn',
            windowLabel: formatDateTimeIST(
              scenario === 'initial' ? '2027-01-01T03:30:00Z' : '2027-01-01T07:30:00Z',
              locale,
            ),
            detail: 'Rotavator + operator · 2 hours estimated',
            actionLabel:
              scenario === 'breakdown'
                ? messages.riskReviewReplacementCta
                : messages.termsHeading,
            actionHref: scenario === 'breakdown' ? '/quotes/quote_machine_b' : '/requests/task_machine',
          },
          {
            id: 'task_labour',
            icon: '♟',
            title: messages.serviceLabour,
            statusLabel: messages.statusConfirmed,
            statusTone: scenario === 'breakdown' || scenario === 'replacement_requested' ? 'warn' : 'ok',
            windowLabel: formatDateTimeIST('2027-01-02T02:30:00Z', locale),
            detail: '4 workers · depends on field preparation',
            actionLabel: messages.meterHeading,
            actionHref: '/requests/task_labour',
          },
          {
            id: 'task_soil',
            icon: '▧',
            title: messages.serviceSoil,
            statusLabel: soilStatus,
            statusTone: soilState === 'APPROVED' ? 'ok' : 'warn',
            windowLabel: messages.evidenceDateLabel,
            detail: messages.soilUnclearUnitAlert,
            actionLabel: messages.evidenceHeading,
            actionHref: '/soil/soil_1',
          },
        ]}
      />

      <Link href="/assistant" className="kr-btn kr-btn-secondary kr-btn-full">
        {messages.addWorkTask}
      </Link>
    </>
  );
}
