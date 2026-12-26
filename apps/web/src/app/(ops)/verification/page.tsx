'use client';

import React from 'react';
import { Verification } from '@/components';
import { KR001_VERIFICATIONS } from '@/fixtures/kr001';
import { useLocale } from '@/i18n/LocaleContext';

export default function OpsVerificationPage() {
  const { messages } = useLocale();

  return (
    <>
      <h1>{messages.opsVerificationHeading}</h1>
      <Verification records={KR001_VERIFICATIONS} />
    </>
  );
}
