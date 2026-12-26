'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { apiClient, ApiError, type SoilReport } from '@/lib/api/generated';
import { useI18n } from '@/lib/i18n/context';
import { useNetworkStatus } from '@/lib/offline/useNetworkStatus';
import { EvidenceCard, MediaUpload, RiskBanner, SupportButton } from '@/components/farmer';

export default function FarmerSoilPage() {
  const params = useParams<{ id: string }>();
  const { t } = useI18n();
  const { isOffline } = useNetworkStatus();
  const [report, setReport] = useState<SoilReport | null>(null);
  const [selectedPlot, setSelectedPlot] = useState('east_field_demo');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    apiClient.getSoilReport(params?.id ?? 'soil_demo_01').then((data) => {
      if (active) setReport(data);
    });
    return () => {
      active = false;
    };
  }, [params]);

  const handleSubmitReview = async () => {
    if (!report) return;
    setErrorMsg(null);
    setBusy(true);
    try {
      const updated = await apiClient.submitSoilReview(report.report_id, {
        confirmed_plot_id: selectedPlot,
        crop_declared: report.crop_declared,
      });
      setReport(updated);
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? t('soil.plotMismatchError') : t('common.errorGeneric'));
    } finally {
      setBusy(false);
    }
  };

  if (!report) return <p>{t('common.loading')}</p>;

  return (
    <>
      <div>
        <h1 className="kr-h1">{t('soil.title')}</h1>
        <p className="kr-muted">{t('soil.subtitle')}</p>
      </div>

      <EvidenceCard
        title={`${report.plot_label} · ${report.sample_date}`}
        statusCode={report.status}
        sourceScope={report.source_scope}
        observedAt={report.observed_at}
        fields={report.fields}
        notice={report.notice}
      />

      <RiskBanner
        title={t('soil.unitUncertainTitle')}
        body={t('soil.unitUncertainBody')}
        severity="warn"
      />

      <MediaUpload title={t('soil.uploadTitle')} />

      {report.status !== 'REVIEW_PENDING' ? (
        <section className="kr-card" aria-label={t('soil.plotConfirmLabel')}>
          <div className="kr-field">
            <label htmlFor="soil-plot-confirm">{t('soil.plotConfirmLabel')}</label>
            <select
              id="soil-plot-confirm"
              className="kr-select"
              value={selectedPlot}
              onChange={(e) => setSelectedPlot(e.target.value)}
            >
              <option value="east_field_demo">East field (matches card)</option>
              <option value="west_field_mismatch">West field (mismatch)</option>
            </select>
          </div>
          {errorMsg ? (
            <div className="kr-banner kr-banner-error" role="alert">
              {errorMsg}
            </div>
          ) : null}
          <button
            type="button"
            className="kr-btn kr-btn-primary kr-btn-full"
            disabled={busy || isOffline}
            onClick={handleSubmitReview}
          >
            {t('soil.submitReview')}
          </button>
        </section>
      ) : (
        <div className="kr-banner kr-banner-info" role="status">
          {t('soil.reviewPending')}
        </div>
      )}

      <Link href="/plan" className="kr-btn kr-btn-secondary kr-btn-full">
        {t('nav.backToPlan')}
      </Link>
      <SupportButton />
    </>
  );
}
