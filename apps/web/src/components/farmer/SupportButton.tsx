'use client';

import React from 'react';
import Link from 'next/link';
import { useI18n } from '@/lib/i18n/context';

interface SupportButtonProps {
  href?: string;
  label?: string;
}

export function SupportButton({ href = '/support', label }: SupportButtonProps) {
  const { t } = useI18n();
  return (
    <Link href={href} className="kr-btn kr-btn-secondary kr-btn-full">
      {label ?? t('common.needHelp')}
    </Link>
  );
}
