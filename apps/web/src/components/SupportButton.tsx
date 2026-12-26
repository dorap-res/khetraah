'use client';

import Link from 'next/link';

export interface SupportButtonProps {
  label?: string;
  href?: string;
  onClick?: () => void;
  testId?: string;
}

export function SupportButton({
  label = 'Contact Saathi support',
  href = '/farmer/help',
  onClick,
  testId = 'support-button',
}: SupportButtonProps) {
  if (onClick) {
    return (
      <button
        type="button"
        className="btn btn-secondary"
        onClick={onClick}
        data-testid={testId}
      >
        {label}
      </button>
    );
  }

  return (
    <Link href={href} className="btn btn-secondary" data-testid={testId}>
      {label}
    </Link>
  );
}
