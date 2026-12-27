import type { CrewProfile } from "./api";

// The pilot uses Indian calendar days even when a device is in a different time zone.
export function workDay(offset = 0) {
  const day = new Date(Date.now() + 330 * 60_000 + offset * 86_400_000);
  return day.toISOString().slice(0, 10);
}
export function dateLabel(day: string, locale: string) {
  return new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(day));
}
export function remaining(crew: CrewProfile, day: string) {
  return Math.max(0, crew.capacity - (crew.confirmed_by_date?.[day] ?? 0));
}
// This only offers a link. Never dispatch based on free text or infer amounts from unrelated numbers.
export function crewHint(text: string) {
  const normalized = text
    .toLowerCase()
    .replace(/[०-९]/g, (c) => String(c.charCodeAt(0) - 0x966));
  const words: Record<string, number> = {
    one: 1,
    two: 2,
    three: 3,
    four: 4,
    five: 5,
    six: 6,
    एक: 1,
    दो: 2,
    दोन: 2,
    तीन: 3,
    चार: 4,
    पाच: 5,
    पाँच: 5,
    पांच: 5,
    छह: 6,
    सहा: 6,
  };
  const match = normalized.match(
    /(?:^|\s)([1-9]\d{0,2}|[a-z\u0900-\u097F]+)\s*(?:workers?\b|labou?rers?\b|hands\b|मज[़]?दूर|मजूर|कामगार)/u,
  );
  if (!match) return null;
  const workers = Number(match[1]) || words[match[1]];
  if (!Number.isInteger(workers)) return null;
  const when = /\btomorrow\b|उद्या|कल/u.test(normalized)
    ? workDay(1)
    : /\btoday\b|आज/u.test(normalized)
      ? workDay()
      : "";
  return { workers, when };
}

export function crewTarget(hint: ReturnType<typeof crewHint>) {
  return hint
    ? `/work?workers=${hint.workers}${hint.when ? `&day=${hint.when}` : ""}`
    : "/work";
}
