'use client';

import React from 'react';
import Link from 'next/link';
import { useLocale } from '@/i18n/LocaleContext';

export interface SupportButtonProps {
  href?: string;
}

export function SupportButton({ href = '/support' }: SupportButtonProps) {
  const { messages } = useLocale();

  return (
    <Link href={href} className="kr-btn kr-btn-secondary kr-btn-full">
      <span aria-hidden="true">?</span>
      <span>{messages.supportButtonLabel}</span>
    </Link>
  );
}
