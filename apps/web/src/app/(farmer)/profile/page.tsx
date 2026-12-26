'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { apiClient, type FarmerProfile, type LocaleCode } from '@/lib/api/generated';
import { useI18n } from '@/lib/i18n/context';
import { wipeOutboxOnLogout } from '@/lib/offline/outbox';
import { formatQuantityWithApprox } from '@/lib/i18n/formatters';

export default function FarmerProfilePage() {
  const router = useRouter();
  const { locale, setLocale, t } = useI18n();
  const [profile, setProfile] = useState<FarmerProfile | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    apiClient.getMe().then((data) => {
      if (active) setProfile(data);
    });
    return () => {
      active = false;
    };
  }, []);

  const handleLocaleChange = async (nextLocale: LocaleCode) => {
    setLocale(nextLocale);
    try {
      const updated = await apiClient.updateMe({ locale: nextLocale });
      setProfile(updated);
    } catch {
      // Locale still applies locally
    }
  };

  const handleLogout = async () => {
    await wipeOutboxOnLogout();
    try {
      await apiClient.logout();
    } catch {
      // Even if offline, local drafts have been wiped
    }
    setStatusMsg(t('auth.loggedOut'));
    router.push('/start');
  };

  return (
    <>
      <div>
        <h1 className="kr-h1">{t('profile.title')}</h1>
        <p className="kr-muted">{t('profile.subtitle')}</p>
      </div>

      <section className="kr-card" aria-label={t('profile.languageLabel')}>
        <div className="kr-field">
          <label htmlFor="profile-locale">{t('profile.languageLabel')}</label>
          <select
            id="profile-locale"
            className="kr-select"
            value={locale}
            onChange={(e) => handleLocaleChange(e.target.value as LocaleCode)}
          >
            <option value="en-IN">English (India)</option>
            <option value="hi-IN">हिन्दी (Hindi)</option>
            <option value="mr-IN">मराठी (Marathi)</option>
          </select>
        </div>
      </section>

      {profile ? (
        <>
          <section className="kr-card" aria-label={t('profile.plotsTitle')}>
            <h2 className="kr-h2">{t('profile.plotsTitle')}</h2>
            {profile.plots.map((plot) => (
              <div className="kr-quiet" key={plot.id}>
                <strong>{plot.label}</strong>
                <p className="kr-small">
                  {formatQuantityWithApprox(
                    plot.area_original.value,
                    plot.area_original.unit,
                    plot.area_original.approx_metric,
                  )}{' '}
                  · {plot.season} · {plot.crop_declared}
                </p>
              </div>
            ))}
          </section>

          <section className="kr-card" aria-label={t('profile.consentsTitle')}>
            <h2 className="kr-h2">{t('profile.consentsTitle')}</h2>
            {profile.consents.map((consent) => (
              <div className="kr-quiet" key={consent.id}>
                <div className="kr-card-head">
                  <strong>{consent.purpose}</strong>
                  <span className="kr-tag">{consent.status}</span>
                </div>
                <p className="kr-small">{consent.recipient}</p>
                <p className="kr-small">
                  {consent.policy_version} · {consent.fields.join(', ')}
                </p>
              </div>
            ))}
          </section>
        </>
      ) : null}

      <section className="kr-card" aria-label={t('auth.logout')}>
        <p className="kr-small">{t('profile.privacyNote')}</p>
        {statusMsg ? (
          <div className="kr-banner kr-banner-info" role="status">
            {statusMsg}
          </div>
        ) : null}
        <button
          type="button"
          className="kr-btn kr-btn-danger kr-btn-full"
          onClick={handleLogout}
          data-testid="logout-button"
        >
          {t('auth.logout')}
        </button>
      </section>
    </>
  );
}
