'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { apiClient, type WarehouseIntake } from '@/lib/api/generated';
import { useI18n } from '@/lib/i18n/context';
import { formatIstDateTime, formatQuantityWithApprox } from '@/lib/i18n/formatters';
import { useNetworkStatus } from '@/lib/offline/useNetworkStatus';
import { ReceiptCard, RiskBanner, StatusTimeline, SupportButton } from '@/components/farmer';

export default function FarmerWarehousePage() {
  const params = useParams<{ id: string }>();
  const { locale, t, statusLabel } = useI18n();
  const { isOffline } = useNetworkStatus();
  const [intake, setIntake] = useState<WarehouseIntake | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    apiClient.getWarehouseIntake(params?.id ?? 'wh_demo_01').then((data) => {
      if (active) setIntake(data);
    });
    return () => {
      active = false;
    };
  }, [params]);

  const handleRequestInquiry = async () => {
    if (!intake) return;
    setBusy(true);
    try {
      const updated = await apiClient.requestWarehouseIntake(intake.intake_id, {
        requested_date: '2027-01-05',
      });
      setIntake(updated);
    } finally {
      setBusy(false);
    }
  };

  if (!intake) return <p>{t('common.loading')}</p>;

  return (
    <>
      <div>
        <h1 className="kr-h1">{t('warehouse.title')}</h1>
        <p className="kr-muted">{t('warehouse.subtitle')}</p>
      </div>

      <section className="kr-card" aria-label={intake.warehouse_name}>
        <div className="kr-card-head">
          <h2 className="kr-h2">{intake.warehouse_name}</h2>
          <span className="kr-tag kr-tag-warn">{statusLabel(intake.status)}</span>
        </div>
        <div className="kr-row">
          <span className="kr-row-label">{t('warehouse.declaredCrop')}</span>
          <span className="kr-row-value">{intake.commodity}</span>
        </div>
        <div className="kr-row">
          <span className="kr-row-label">{t('warehouse.declaredQty')}</span>
          <span className="kr-row-value">
            {formatQuantityWithApprox(
              intake.declared_quantity.value,
              intake.declared_quantity.unit,
              intake.declared_quantity.approx_metric,
            )}
          </span>
        </div>
        <div className="kr-row">
          <span className="kr-row-label">{t('warehouse.capacityStatus')}</span>
          <span className="kr-row-value">{statusLabel(intake.capacity_status)}</span>
        </div>
        <p className="kr-small">
          {t('common.observedLabel')}: {formatIstDateTime(intake.capacity_observed_at, locale)}
        </p>
      </section>

      {intake.capacity_status === 'STALE' ? (
        <RiskBanner
          title={statusLabel('STALE')}
          body={t('warehouse.staleCapacityNotice')}
          severity="warn"
        />
      ) : null}

      <StatusTimeline title={t('warehouse.title')} steps={intake.timeline} />

      <ReceiptCard
        title={t('warehouse.receiptTitle')}
        referenceId={intake.official_receipt_ref ?? t('warehouse.receiptNotIssued')}
        verified={intake.official_receipt_verified}
        verifiedLabel={
          intake.official_receipt_verified
            ? t('warehouse.receiptVerified')
            : t('warehouse.receiptNotIssued')
        }
      />

      {intake.status === 'INTAKE_REQUESTED' ? (
        <div className="kr-banner kr-banner-info" role="status">
          {t('warehouse.inquirySent')}
        </div>
      ) : (
        <button
          type="button"
          className="kr-btn kr-btn-primary kr-btn-full"
          disabled={busy || isOffline}
          onClick={handleRequestInquiry}
        >
          {t('warehouse.requestInquiry')}
        </button>
      )}

      <Link href="/finance/fin_demo_01" className="kr-btn kr-btn-secondary kr-btn-full">
        {t('home.serviceFinance')}
      </Link>
      <SupportButton />
    </>
  );
}
