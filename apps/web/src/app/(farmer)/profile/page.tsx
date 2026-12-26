'use client';

import React from 'react';
import Link from 'next/link';
import { useLocale } from '@/i18n/LocaleContext';

export default function ProfilePage() {
  const { messages } = useLocale();

  return (
    <>
      <h1>{messages.navProfile}</h1>
      <section className="kr-card">
        <p>{messages.sharedPhoneNotice}</p>
        <p className="kr-quiet">{messages.authBoundaryNotice}</p>
        <Link href="/start" className="kr-btn kr-btn-secondary kr-btn-full">
          {messages.startHeading}
        </Link>
      </section>
    </>
  );
}
