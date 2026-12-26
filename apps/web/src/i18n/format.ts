import type { Locale } from './types';

const INTL_LOCALES: Record<Locale, string> = {
  en: 'en-IN',
  hi: 'hi-IN',
  mr: 'mr-IN',
};

/**
 * Formats integer paise to localized INR currency without floating-point arithmetic drift.
 */
export function formatPaiseToINR(paise: number, locale: Locale): string {
  const rupees = Math.trunc(paise / 100);
  const remainderPaise = Math.abs(paise % 100);
  const amount = remainderPaise === 0 ? rupees : Number(`${rupees}.${String(remainderPaise).padStart(2, '0')}`);

  return new Intl.NumberFormat(INTL_LOCALES[locale], {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: remainderPaise === 0 ? 0 : 2,
    maximumFractionDigits: remainderPaise === 0 ? 0 : 2,
  }).format(amount);
}

/**
 * Formats an ISO UTC timestamp in Asia/Kolkata timezone for the active locale.
 */
export function formatDateTimeIST(isoString: string, locale: Locale): string {
  const date = new Date(isoString);
  return new Intl.DateTimeFormat(INTL_LOCALES[locale], {
    timeZone: 'Asia/Kolkata',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date);
}

/**
 * Formats a date-only label in Asia/Kolkata timezone.
 */
export function formatDateIST(isoString: string, locale: Locale): string {
  const date = new Date(isoString);
  return new Intl.DateTimeFormat(INTL_LOCALES[locale], {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

/**
 * Preserves original declared unit and approximate metric conversion separately (Buildbook Section 2).
 */
export function formatQuantityWithOriginalUnit(
  value: string,
  unit: string,
  approxMetric: string,
  locale: Locale,
): string {
  const numericValue = Number(value);
  const formatted = Number.isFinite(numericValue)
    ? new Intl.NumberFormat(INTL_LOCALES[locale]).format(numericValue)
    : value;
  return `${formatted} ${unit} (≈ ${approxMetric})`;
}

/**
 * Builds a spoken readback string for critical date, money, and unit confirmation.
 */
export function buildCriticalReadback(
  locale: Locale,
  params: { label: string; amountPaise?: number; isoDate?: string; unitText?: string },
): string {
  const parts: string[] = [params.label];
  if (typeof params.amountPaise === 'number') {
    parts.push(formatPaiseToINR(params.amountPaise, locale));
  }
  if (params.isoDate) {
    parts.push(formatDateTimeIST(params.isoDate, locale));
  }
  if (params.unitText) {
    parts.push(params.unitText);
  }
  return parts.join('. ');
}
