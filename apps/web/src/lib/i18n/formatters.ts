import type { LocaleCode } from '@/lib/api/generated';

/**
 * Formats integer paise to INR string without floating-point financial arithmetic.
 * Examples:
 *   270000 -> "₹2,700"
 *   270050 -> "₹2,700.50"
 *   -30000 -> "-₹300"
 */
export function formatPaise(paise: number, locale: LocaleCode = 'en-IN'): string {
  const safeInt = Math.trunc(paise);
  const sign = safeInt < 0 ? '-' : '';
  const abs = Math.abs(safeInt);
  const rupees = Math.floor(abs / 100);
  const remPaise = abs % 100;

  const formattedRupees = new Intl.NumberFormat(locale, {
    maximumFractionDigits: 0,
  }).format(rupees);

  if (remPaise === 0) {
    return `${sign}₹${formattedRupees}`;
  }
  const paddedPaise = String(remPaise).padStart(2, '0');
  return `${sign}₹${formattedRupees}.${paddedPaise}`;
}

/**
 * Formats signed price delta from integer paise (e.g. +₹300).
 */
export function formatPaiseDelta(deltaPaise: number, locale: LocaleCode = 'en-IN'): string {
  if (deltaPaise > 0) return `+${formatPaise(deltaPaise, locale)}`;
  return formatPaise(deltaPaise, locale);
}

/**
 * Formats an ISO timestamp in Asia/Kolkata (IST) for locale-aware display.
 */
export function formatIstDateTime(iso: string, locale: LocaleCode = 'en-IN'): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const formatted = new Intl.DateTimeFormat(locale, {
    timeZone: 'Asia/Kolkata',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(date);
  return `${formatted} IST`;
}

/**
 * Formats a time window [start, end) in Asia/Kolkata.
 */
export function formatIstWindow(startIso: string, endIso: string, locale: LocaleCode = 'en-IN'): string {
  const start = new Date(startIso);
  const end = new Date(endIso);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
    return `${startIso} – ${endIso}`;
  }
  const datePart = new Intl.DateTimeFormat(locale, {
    timeZone: 'Asia/Kolkata',
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(start);
  const timeFmt = new Intl.DateTimeFormat(locale, {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
  return `${datePart}, ${timeFmt.format(start)}–${timeFmt.format(end)} IST`;
}

/**
 * Formats original unit alongside approximate metric conversion without overwriting original unit.
 */
export function formatQuantityWithApprox(value: string, unit: string, approxMetric?: string): string {
  const base = `${value} ${unit}`;
  return approxMetric ? `${base} (~${approxMetric})` : base;
}
