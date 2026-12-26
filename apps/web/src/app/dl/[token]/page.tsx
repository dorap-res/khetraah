'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { apiClient, type DeepLinkResolveResponse } from '@/lib/api/generated';
import { isValidOpaqueToken, PENDING_DEEP_LINK_STORAGE_KEY } from '@/lib/auth/deepLink';
import { useI18n } from '@/lib/i18n/context';
import { FarmerShell } from '@/components/shared/FarmerShell';

export default function TelegramDeepLinkPage() {
  const params = useParams<{ token: string }>();
  const router = useRouter();
  const { t } = useI18n();
  const [result, setResult] = useState<DeepLinkResolveResponse | null>(null);

  useEffect(() => {
    let active = true;
    const token = params?.token ?? '';

    if (!isValidOpaqueToken(token)) {
      setResult({ status: 'INVALID', requires_auth: false });
      return;
    }

    apiClient
      .resolveDeepLink({ token })
      .then((res) => {
        if (!active) return;
        if (res.status === 'VALID' && res.target_path) {
          router.replace(res.target_path);
          return;
        }
        if (res.status === 'AUTH_REQUIRED') {
          try {
            window.sessionStorage.setItem(PENDING_DEEP_LINK_STORAGE_KEY, token);
          } catch {
            // Ignore sessionStorage restrictions
          }
          router.replace('/start?from=dl');
          return;
        }
        setResult(res);
      })
      .catch(() => {
        if (active) setResult({ status: 'INVALID', requires_auth: false });
      });

    return () => {
      active = false;
    };
  }, [params, router]);

  return (
    <FarmerShell>
      {!result ? (
        <section className="kr-card" role="status" aria-live="polite">
          <h1 className="kr-h1">{t('auth.deepLinkOpening')}</h1>
        </section>
      ) : result.status === 'EXPIRED' ? (
        <section className="kr-card" role="alert">
          <span className="kr-tag kr-tag-error">EXPIRED</span>
          <h1 className="kr-h1">{t('auth.deepLinkExpiredTitle')}</h1>
          <p>{t('auth.deepLinkExpiredBody')}</p>
          <Link href="/start" className="kr-btn kr-btn-primary kr-btn-full">
            {t('auth.goToStart')}
          </Link>
        </section>
      ) : (
        <section className="kr-card" role="alert">
          <span className="kr-tag kr-tag-error">INVALID</span>
          <h1 className="kr-h1">{t('auth.deepLinkInvalidTitle')}</h1>
          <p>{t('auth.deepLinkInvalidBody')}</p>
          <Link href="/start" className="kr-btn kr-btn-primary kr-btn-full">
            {t('auth.goToStart')}
          </Link>
        </section>
      )}
    </FarmerShell>
  );
}
