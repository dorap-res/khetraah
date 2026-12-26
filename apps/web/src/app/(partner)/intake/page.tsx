'use client';

import React from 'react';
import { ReceiptCard } from '@/components';
import { formatQuantityWithOriginalUnit } from '@/i18n/format';
import { useLocale } from '@/i18n/LocaleContext';
import { useFixture } from '@/state/FixtureContext';

export default function PartnerIntakePage() {
  const { locale, messages } = useLocale();
  const { isOffline, warehouseState, acceptWarehouseIntake, verifySampleReceipt } = useFixture();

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
      <h1>{messages.navPartnerIntake}</h1>

      <ReceiptCard
        repositoryNamespace="wdra.sandbox.unissued"
        receiptRef={warehouseState === 'RECEIPT_VERIFIED' ? 'SANDBOX-ENWR-001' : 'Not issued'}
        statusLabel={statusLabel}
        statusTone={warehouseState === 'RECEIPT_VERIFIED' ? 'ok' : 'warn'}
        verified={warehouseState === 'RECEIPT_VERIFIED'}
        details={[
          {
            label: 'Declared crop',
            value: `Wheat · ${formatQuantityWithOriginalUnit('20', 'quintals', '2,000 kg', locale)}`,
          },
        ]}
      />

      <div className="kr-actions">
        {warehouseState === 'INTAKE_REQUESTED' ? (
          <button
            type="button"
            className="kr-btn kr-btn-primary"
            disabled={isOffline}
            onClick={acceptWarehouseIntake}
          >
            {messages.partnerAcceptJobCta}
          </button>
        ) : null}

        {warehouseState === 'INTAKE_ACCEPTED' ? (
          <button
            type="button"
            className="kr-btn kr-btn-secondary"
            disabled={isOffline}
            onClick={verifySampleReceipt}
          >
            {messages.statusReceiptVerified}
          </button>
        ) : null}
      </div>
    </>
  );
}
