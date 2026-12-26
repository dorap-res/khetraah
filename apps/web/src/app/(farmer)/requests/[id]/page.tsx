'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { apiClient, type BookingDetail } from '@/lib/api/generated';
import { useI18n } from '@/lib/i18n/context';
import { useNetworkStatus } from '@/lib/offline/useNetworkStatus';
import { formatPaise } from '@/lib/i18n/formatters';
import {
  MeterAttendanceReview,
  ProviderResponseLabel,
  ReceiptCard,
  RiskBanner,
  StatusTimeline,
  SupportButton,
} from '@/components/farmer';

export default function FarmerRequestDetailPage() {
  const params = useParams<{ id: string }>();
  const { locale, t, statusLabel } = useI18n();
  const { isOffline } = useNetworkStatus();
  const [booking, setBooking] = useState<BookingDetail | null>(null);

  useEffect(() => {
    let active = true;
    apiClient.getBooking(params?.id ?? 'br_labour_01').then((data) => {
      if (active) setBooking(data);
    });
    return () => {
      active = false;
    };
  }, [params]);

  const handleAcknowledge = async (actualQty: string, accepted: boolean) => {
    if (!booking) return;
    const updated = await apiClient.acknowledgeBooking(booking.booking_id, {
      actual_quantity: actualQty,
      accepted,
    });
    setBooking(updated);
  };

  if (!booking) return <p>{t('common.loading')}</p>;

  return (
    <>
      <div>
        <h1 className="kr-h1">{booking.title}</h1>
        <p className="kr-muted">{booking.provider_name}</p>
      </div>

      <ProviderResponseLabel
        providerConfirmed={booking.provider_confirmed}
        statusCode={booking.status}
      />

      {booking.risk === 'PREDECESSOR_RISK' ? (
        <RiskBanner
          title={t('plan.riskBreakdownTitle')}
          body={t('plan.riskBreakdownBody')}
          severity="warn"
          actionHref="/quotes/q_machine_2"
          actionLabel={t('quote.title')}
        />
      ) : null}

      <section className="kr-card" aria-label={t('request.title')}>
        <div className="kr-row">
          <span className="kr-row-label">{t('quote.workWindow')}</span>
          <span className="kr-row-value">{booking.window_label}</span>
        </div>
        <div className="kr-row">
          <span className="kr-row-label">{t('quote.priceType')}</span>
          <span className="kr-row-value">{statusLabel(booking.price_type)}</span>
        </div>
        {booking.lines.map((line) => (
          <div className="kr-row" key={line.label}>
            <span className="kr-row-label">{line.label}</span>
            <span className="kr-row-value kr-money">{formatPaise(line.amount_paise, locale)}</span>
          </div>
        ))}
        <div className="kr-row">
          <span className="kr-row-label">{t('quote.estimatedTotal')}</span>
          <span className="kr-row-value kr-money">{formatPaise(booking.total_paise, locale)}</span>
        </div>
      </section>

      <StatusTimeline title={t('request.timelineTitle')} steps={booking.timeline} />

      <MeterAttendanceReview
        summary={booking.meter_review}
        isOffline={isOffline}
        onAcknowledge={handleAcknowledge}
      />

      {booking.receipt_ref ? (
        <ReceiptCard
          title={t('common.receiptTitle')}
          referenceId={booking.receipt_ref}
          verified={booking.provider_confirmed}
          verifiedLabel={statusLabel(booking.status)}
          amountPaise={booking.total_paise}
          actualPaidPaise={booking.actual_paid_paise}
        />
      ) : null}

      <Link href="/plan" className="kr-btn kr-btn-secondary kr-btn-full">
        {t('nav.backToPlan')}
      </Link>
      <SupportButton />
    </>
  );
}
