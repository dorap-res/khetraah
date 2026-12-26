'use client';

import React from 'react';
import { ConsentPanel, RiskBanner, SupportButton } from '@/components';
import { useLocale } from '@/i18n/LocaleContext';
import { useFixture } from '@/state/FixtureContext';

export default function FinancePage() {
  const { messages } = useLocale();
  const { isOffline, referralState, saveFinanceDraft } = useFixture();

  return (
    <>
      <h1>{messages.financeHeading}</h1>

      <RiskBanner
        title={messages.financeHeading}
        body={messages.financeNoLenderNotice}
        severity="info"
      />

      <ConsentPanel
        id="kr-finance-consent"
        checkboxLabel={messages.financeConsentLabel}
        confirmLabel={messages.financeSaveDraftCta}
        cancelHref="/warehouse/wh_1"
        isOffline={isOffline}
        onConfirm={saveFinanceDraft}
        confirmedNotice={referralState === 'REFERRAL_DRAFT' ? messages.statusReferralDraft : null}
      />

      <SupportButton />
    </>
  );
}
