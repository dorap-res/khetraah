import {
  wantsCancel,
  wantsCrew,
  wantsReport,
  wantsStatus,
} from "./chatActions";

// Model-proposed replies are advisory text only. Drop anything that reads like a request for
// an action, so a tap can never start a booking, cancellation or report on the model's behalf.
export function suggestionsFrom(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const seen = new Set<string>();
  const items: string[] = [];
  for (const raw of value) {
    if (typeof raw !== "string") continue;
    const text = raw.replace(/\s+/g, " ").trim();
    const key = text.toLocaleLowerCase();
    if (
      !text ||
      text.length > 60 ||
      seen.has(key) ||
      wantsCrew(text) ||
      wantsStatus(text) ||
      wantsCancel(text) ||
      wantsReport(text)
    )
      continue;
    seen.add(key);
    items.push(text);
    if (items.length === 4) break;
  }
  return items.length ? items : undefined;
}
