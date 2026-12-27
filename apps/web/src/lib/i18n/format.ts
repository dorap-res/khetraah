import { getMessages } from "./messages";
import type { SupportedLocale } from "./types";

const formatters = new Map<SupportedLocale, Intl.NumberFormat>();

function getCurrencyFormatter(locale: SupportedLocale): Intl.NumberFormat {
  let formatter = formatters.get(locale);
  if (!formatter) {
    formatter = new Intl.NumberFormat(locale, {
      style: "currency",
      currency: "INR",
      maximumFractionDigits: 0,
    });
    formatters.set(locale, formatter);
  }
  return formatter;
}

export function formatInr(rupees: number, locale: SupportedLocale): string {
  const safeValue = Number.isFinite(rupees) ? rupees : 0;
  return getCurrencyFormatter(locale).format(safeValue);
}

export function formatInrFromPaise(
  paise: number | null | undefined,
  locale: SupportedLocale
): string {
  if (typeof paise !== "number" || !Number.isFinite(paise)) {
    return "—";
  }
  return formatInr(paise / 100, locale);
}

function normalizeCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[\s\-/]+/g, "_")
    .replace(/_+/g, "_");
}

export function formatStatusLabel(
  rawStatus: string,
  locale: SupportedLocale
): string {
  const normalized = normalizeCode(rawStatus);
  const messages = getMessages(locale);
  return messages.statuses[normalized] ?? messages.statuses.PENDING;
}

export function formatConsentPurpose(
  purpose: string,
  locale: SupportedLocale
): string {
  const normalized = normalizeCode(purpose);
  const messages = getMessages(locale);
  return messages.purposes[normalized] ?? purpose;
}
