'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { apiClient, type SeedCheck } from '@/lib/api/generated';
import { useI18n } from '@/lib/i18n/context';
import { useNetworkStatus } from '@/lib/offline/useNetworkStatus';
import { EvidenceCard, MediaUpload, RiskBanner, SupportButton } from '@/components/farmer';

export default function FarmerSeedPage() {
  const params = useParams<{ id: string }>();
  const { t, statusLabel } = useI18n();
  const { isOffline } = useNetworkStatus();
  const [check, setCheck] = useState<SeedCheck | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    apiClient.getSeedCheck(params?.id ?? 'seed_demo_01').then((data) => {
      if (active) setCheck(data);
    });
    return () => {
      active = false;
    };
  }, [params]);

  const handleManualReview = async () => {
    if (!check) return;
    setBusy(true);
    try {
      const updated = await apiClient.requestSeedReview(check.check_id, {
        reason: 'Registry source unavailable; manual verification requested by farmer',
      });
      setCheck(updated);
    } finally {
      setBusy(false);
    }
  };

  if (!check) return <p>{t('common.loading')}</p>;

  return (
    <>
      <div>
        <h1 className="kr-h1">{t('seed.title')}</h1>
        <p className="kr-muted">{t('seed.subtitle')}</p>
      </div>

      <EvidenceCard
        title={`${t('seed.lotLabel')}: ${check.lot_label}`}
        statusCode={check.status}
        sourceScope={`${check.source_kind} (${statusLabel(check.source_status)})`}
        observedAt={check.attempted_at}
        fields={check.fields}
        isError={check.status === 'MISMATCH'}
      />

      <section className="kr-card" aria-label={t('seed.registryStatus')}>
        <div className="kr-row">
          <span className="kr-row-label">{t('seed.germinationLabel')}</span>
          <span className="kr-row-value">{check.declared_germination_percent}%</span>
        </div>
        <div className="kr-row">
          <span className="kr-row-label">{t('seed.physicalAuth')}</span>
          <span className="kr-row-value">{statusLabel(check.physical_authenticity)}</span>
        </div>
      </section>

      <RiskBanner
        title={t('seed.registryStatus')}
        body={t('seed.qrSafetyNotice')}
        severity="info"
      />

      <MediaUpload title={t('seed.uploadTitle')} />

      {check.status === 'REVIEW_PENDING' ? (
        <div className="kr-banner kr-banner-info" role="status">
          {t('seed.manualReviewPending')}
        </div>
      ) : (
        <button
          type="button"
          className="kr-btn kr-btn-primary kr-btn-full"
          disabled={busy || isOffline}
          onClick={handleManualReview}
        >
          {t('seed.requestManualReview')}
        </button>
      )}

      <Link href="/plan" className="kr-btn kr-btn-secondary kr-btn-full">
        {t('nav.backToPlan')}
      </Link>
      <SupportButton />
    </>
  );
}
