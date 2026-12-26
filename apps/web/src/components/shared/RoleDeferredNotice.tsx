'use client';

import React from 'react';
import Link from 'next/link';
import { useI18n } from '@/lib/i18n/context';

interface RoleDeferredNoticeProps {
  roleName: 'Partner' | 'FPO / Operations';
}

export function RoleDeferredNotice({ roleName }: RoleDeferredNoticeProps) {
  const { t } = useI18n();

  return (
    <section className="kr-card" aria-label={t('roles.deferredTitle')}>
      <span className="kr-tag kr-tag-info">{roleName} · Milestone 2</span>
      <h1 className="kr-h1">{t('roles.deferredTitle')}</h1>
      <p>{t('roles.deferredBody')}</p>
      <div className="kr-quiet">{t('roles.interimWorkflow')}</div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
        <Link href="/support" className="kr-btn kr-btn-primary kr-btn-full">
          {t('roles.openSupport')}
        </Link>
        <Link href="/home" className="kr-btn kr-btn-secondary kr-btn-full">
          {t('roles.goToFarmerHome')}
        </Link>
      </div>
    </section>
  );
}
