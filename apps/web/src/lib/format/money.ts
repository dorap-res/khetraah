/**
 * Integer-paise INR money formatting.
 * Zero floating-point arithmetic is used for financial values.
 */
import type { Locale } from "@/lib/i18n/types";

const LOCALE_MAP: Record<Locale, string> = {
  en: "en-IN",
  hi: "hi-IN",
  mr: "mr-IN",
};

export function formatPaise(paise: number, locale: Locale = "en"): string {
  const safe = Math.trunc(paise);
  const negative = safe < 0;
  const abs = Math.abs(safe);
  const rupees = Math.floor(abs / 100);
  const remPaise = abs % 100;

  const formattedRupees = new Intl.NumberFormat(LOCALE_MAP[locale], {
    maximumFractionDigits: 0,
  }).format(rupees);

  const sign = negative ? "-" : "";
  if (remPaise === 0) {
    return `${sign}₹${formattedRupees}`;
  }
  const padded = String(remPaise).padStart(2, "0");
  return `${sign}₹${formattedRupees}.${padded}`;
}

export function formatSignedDeltaPaise(deltaPaise: number, locale: Locale = "en"): string {
  const safe = Math.trunc(deltaPaise);
  if (safe > 0) {
    return `+${formatPaise(safe, locale)}`;
  }
  return formatPaise(safe, locale);
}

export function formatIstDateTime(isoString: string, locale: Locale = "en"): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) return isoString;
  return new Intl.DateTimeFormat(LOCALE_MAP[locale], {
    timeZone: "Asia/Kolkata",
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}
