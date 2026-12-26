'use client';

import React from 'react';
import Link from 'next/link';
import { useLocale } from '@/i18n/LocaleContext';
import type { Locale } from '@/i18n/types';

const ONBOARDING_LOCALES: Array<{
  code: Locale;
  nativeName: string;
  sampleReadback: string;
}> = [
  {
    code: 'mr',
    nativeName: 'मराठी',
    sampleReadback: 'नमस्कार. खेतराह हार्वेस्ट लेजरमध्ये तुमचे स्वागत आहे.',
  },
  {
    code: 'hi',
    nativeName: 'हिन्दी',
    sampleReadback: 'नमस्ते। खेतराह हार्वेस्ट लेजर में आपका स्वागत है।',
  },
  {
    code: 'en',
    nativeName: 'English',
    sampleReadback: 'Namaste. Welcome to KhetRaah Harvest Ledger.',
  },
];

export default function StartPage() {
  const { locale, messages, setLocale, speakReadback } = useLocale();

  return (
    <>
      <section className="kr-card" aria-labelledby="kr-start-heading">
        <h1 id="kr-start-heading">{messages.startHeading}</h1>
        <p className="kr-muted">{messages.startSubheading}</p>

        <div className="kr-timeline">
          {ONBOARDING_LOCALES.map((item) => (
            <div className="kr-card" key={item.code}>
              <div className="kr-actions">
                <button
                  type="button"
                  lang={item.code}
                  className={locale === item.code ? 'kr-btn kr-btn-primary' : 'kr-btn kr-btn-secondary'}
                  aria-pressed={locale === item.code}
                  onClick={() => setLocale(item.code)}
                >
                  {item.nativeName}
                </button>
                <button
                  type="button"
                  className="kr-btn kr-btn-secondary"
                  onClick={() => {
                    setLocale(item.code);
                    speakReadback(item.sampleReadback);
                  }}
                >
                  <span aria-hidden="true">🔊</span>
                  <span>{messages.listenSample}</span>
                </button>
              </div>
            </div>
          ))}
        </div>

        <Link href="/home" className="kr-btn kr-btn-primary kr-btn-full">
          {messages.continueToHome}
        </Link>

        <p className="kr-quiet">{messages.sharedPhoneNotice}</p>
      </section>
    </>
  );
}
