'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { apiClient, ApiError } from '@/lib/api/generated';
import { PENDING_DEEP_LINK_STORAGE_KEY } from '@/lib/auth/deepLink';
import { useI18n } from '@/lib/i18n/context';
import { useNetworkStatus } from '@/lib/offline/useNetworkStatus';

export default function FarmerStartPage() {
  const router = useRouter();
  const { locale, setLocale, t } = useI18n();
  const { isOffline } = useNetworkStatus();
  const [phoneHint, setPhoneHint] = useState('');
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [code, setCode] = useState('123456');
  const [pendingToken, setPendingToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    try {
      const saved = window.sessionStorage.getItem(PENDING_DEEP_LINK_STORAGE_KEY);
      if (saved) setPendingToken(saved);
    } catch {
      // Ignore storage restrictions
    }
  }, []);

  const handleRequestOtp = async () => {
    setError(null);
    setBusy(true);
    try {
      const res = await apiClient.requestOtp({
        channel: 'TELEGRAM',
        contact_hint: phoneHint || undefined,
        purpose: 'FARMER_LOGIN',
      });
      setChallengeId(res.challenge_id);
    } catch (err) {
      setError(err instanceof ApiError ? err.problem.detail : t('common.errorGeneric'));
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const res = await apiClient.verifyOtp({
        challenge_id: challengeId ?? 'sandbox_direct',
        code,
        deep_link_token: pendingToken ?? undefined,
      });
      try {
        window.sessionStorage.removeItem(PENDING_DEEP_LINK_STORAGE_KEY);
      } catch {
        // Ignore
      }
      router.push(res.redirect_path || '/home');
    } catch (err) {
      setError(err instanceof ApiError ? err.problem.detail : t('common.errorGeneric'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div>
        <h1 className="kr-h1">{t('auth.startTitle')}</h1>
        <p className="kr-muted">{t('auth.startSubtitle')}</p>
      </div>

      {pendingToken ? (
        <div className="kr-banner kr-banner-info" role="status">
          <strong>{t('auth.loginRequiredForLink')}</strong>
        </div>
      ) : null}

      <section className="kr-card" aria-label={t('profile.languageLabel')}>
        <div className="kr-field">
          <label htmlFor="start-locale">{t('profile.languageLabel')}</label>
          <select
            id="start-locale"
            className="kr-select"
            value={locale}
            onChange={(e) => setLocale(e.target.value as 'en-IN' | 'hi-IN' | 'mr-IN')}
          >
            <option value="en-IN">English (India)</option>
            <option value="hi-IN">हिन्दी (Hindi)</option>
            <option value="mr-IN">मराठी (Marathi)</option>
          </select>
        </div>
      </section>

      <section className="kr-card" aria-label={t('auth.otpPrompt')}>
        <p>{t('auth.otpPrompt')}</p>
        <div className="kr-field">
          <label htmlFor="phone-hint">{t('auth.phoneLabel')}</label>
          <input
            id="phone-hint"
            className="kr-input"
            inputMode="tel"
            autoComplete="tel"
            value={phoneHint}
            onChange={(e) => setPhoneHint(e.target.value)}
            placeholder="+91 9XXXXXXXXX"
          />
        </div>
        {!challengeId ? (
          <button
            type="button"
            className="kr-btn kr-btn-secondary kr-btn-full"
            disabled={busy || isOffline}
            onClick={handleRequestOtp}
          >
            {t('auth.requestOtp')}
          </button>
        ) : null}

        <form onSubmit={handleVerifyOtp} style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div className="kr-field">
            <label htmlFor="otp-code">{t('auth.codeLabel')}</label>
            <input
              id="otp-code"
              className="kr-input"
              inputMode="numeric"
              value={code}
              onChange={(e) => setCode(e.target.value)}
              maxLength={6}
            />
          </div>
          <p className="kr-small">{t('auth.sandboxHint')}</p>
          {error ? (
            <div className="kr-banner kr-banner-error" role="alert">
              {error}
            </div>
          ) : null}
          <button
            type="submit"
            className="kr-btn kr-btn-primary kr-btn-full"
            disabled={busy || isOffline}
          >
            {t('auth.verifyOtp')}
          </button>
        </form>
      </section>

      <section className="kr-card" aria-label="Role navigation">
        <p className="kr-small">{t('roles.deferredTitle')}</p>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
          <Link href="/partner" className="kr-btn kr-btn-secondary">
            Partner status
          </Link>
          <Link href="/ops" className="kr-btn kr-btn-secondary">
            FPO / Ops status
          </Link>
        </div>
      </section>
    </>
  );
}
