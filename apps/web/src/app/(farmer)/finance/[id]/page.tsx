'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { apiClient, type FinanceReferral } from '@/lib/api/generated';
import { useI18n } from '@/lib/i18n/context';
import { ConsentPanel, ReceiptCard, RiskBanner, SupportButton } from '@/components/farmer';

export default function FarmerFinancePage() {
  const params = useParams<{ id: string }>();
  const { t, statusLabel } = useI18n();
  const [referral, setReferral] = useState<FinanceReferral | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);

  useEffect(() => {
    let active = true;
    apiClient.getFinanceReferral(params?.id ?? 'fin_demo_01').then((data) => {
      if (active) setReferral(data);
    });
    return () => {
      active = false;
    };
  }, [params]);

  if (!referral) return <p>{t('common.loading')}</p>;

  const gateOpen =
    referral.regulated_partner_approved && referral.verified_receipt && referral.kfs_available;

  return (
    <>
      <div>
        <h1 className="kr-h1">{t('finance.title')}</h1>
        <p className="kr-muted">{t('finance.subtitle')}</p>
      </div>

      <RiskBanner
        title={t('finance.gateClosedTitle')}
        body={t('finance.gateClosedBody')}
        severity="warn"
      />

      <ReceiptCard
        title={t('warehouse.receiptTitle')}
        referenceId={referral.receipt_ref}
        verified={referral.verified_receipt}
        verifiedLabel={statusLabel(referral.status)}
        note={referral.notice}
      />

      <div className="kr-banner kr-banner-info" role="note">
        {t('finance.noCredentialsNotice')}
      </div>

      <ConsentPanel
        title={t('quote.consentTitle')}
        checkboxLabel={t('finance.consentLabel')}
        checked={acknowledged}
        onCheckedChange={setAcknowledged}
        submitLabel={t('finance.submitDisabled')}
        onSubmit={() => {
          // Gate closed in sandbox; backend also rejects 422 FINANCE_GATE_CLOSED
        }}
        disabled={!gateOpen}
      />

      <Link href="/warehouse/wh_demo_01" className="kr-btn kr-btn-secondary kr-btn-full">
        {t('home.serviceWarehouse')}
      </Link>
      <SupportButton />
    </>
  );
}
