'use client';

import React from 'react';
import Link from 'next/link';
import { ReceiptCard, StatusTimeline, SupportButton } from '@/components';
import { formatQuantityWithOriginalUnit } from '@/i18n/format';
import { useLocale } from '@/i18n/LocaleContext';
import { useFixture } from '@/state/FixtureContext';

export default function WarehousePage() {
  const { locale, messages } = useLocale();
  const { isOffline, warehouseState, requestWarehouseIntake } = useFixture();

  const statusLabel =
    warehouseState === 'RECEIPT_VERIFIED'
      ? messages.statusReceiptVerified
      : warehouseState === 'INTAKE_ACCEPTED'
        ? messages.statusIntakeAccepted
        : warehouseState === 'INTAKE_REQUESTED'
          ? messages.statusIntakeRequested
          : messages.statusInquiryOnly;

  return (
    <>
      <h1>{messages.warehouseHeading}</h1>

      <StatusTimeline
        heading={messages.warehouseHeading}
        steps={[
          {
            id: 'wh1',
            title: '1. Intake capacity review',
            detail: formatQuantityWithOriginalUnit('20', 'quintals', '2,000 kg', locale),
            state:
              warehouseState === 'INTAKE_ACCEPTED' || warehouseState === 'RECEIPT_VERIFIED'
                ? 'done'
                : 'current',
          },
          {
            id: 'wh2',
            title: '2. Official e-NWR receipt',
            detail: messages.receiptUnverifiedDisclaimer,
            state:
              warehouseState === 'RECEIPT_VERIFIED'
                ? 'done'
                : warehouseState === 'INTAKE_ACCEPTED'
                  ? 'current'
                  : 'upcoming',
          },
          {
            id: 'wh3',
            title: '3. Regulated lender inquiry',
            detail: messages.financeNoLenderNotice,
            state: warehouseState === 'RECEIPT_VERIFIED' ? 'current' : 'upcoming',
          },
        ]}
      />

      <ReceiptCard
        repositoryNamespace="wdra.sandbox.unissued"
        receiptRef={warehouseState === 'RECEIPT_VERIFIED' ? 'SANDBOX-ENWR-001' : 'Not issued'}
        statusLabel={statusLabel}
        statusTone={warehouseState === 'RECEIPT_VERIFIED' ? 'ok' : 'warn'}
        verified={warehouseState === 'RECEIPT_VERIFIED'}
        details={[
          {
            label: 'Declared wheat',
            value: formatQuantityWithOriginalUnit('20', 'quintals', '2,000 kg', locale),
          },
        ]}
      />

      {warehouseState === 'INQUIRY' ? (
        <button
          type="button"
          className="kr-btn kr-btn-primary kr-btn-full"
          disabled={isOffline}
          onClick={requestWarehouseIntake}
        >
          {messages.warehouseRequestIntakeCta}
        </button>
      ) : null}

      <Link href="/finance/fin_1" className="kr-btn kr-btn-secondary kr-btn-full">
        {messages.financeHeading}
      </Link>

      <SupportButton />
    </>
  );
}
