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

// Number words up to ten in English, Hindi and Marathi. Digits cover larger crews.
const NUMBER_WORDS = new Map<string, number>([
  ["one", 1],
  ["two", 2],
  ["three", 3],
  ["four", 4],
  ["five", 5],
  ["six", 6],
  ["seven", 7],
  ["eight", 8],
  ["nine", 9],
  ["ten", 10],
  ["एक", 1],
  ["दो", 2],
  ["दोन", 2],
  ["तीन", 3],
  ["चार", 4],
  ["पाच", 5],
  ["पाँच", 5],
  ["पांच", 5],
  ["छह", 6],
  ["छः", 6],
  ["सहा", 6],
  ["सात", 7],
  ["आठ", 8],
  ["नौ", 9],
  ["नऊ", 9],
  ["दस", 10],
  ["दहा", 10],
]);
// Devanagari has no \b, so a letter, mark or digit on either side means "inside a word".
const START = "(?<![\\p{L}\\p{M}\\p{N}])";
const END = "(?![\\p{L}\\p{M}\\p{N}])";
const NUMBER = `(?:[1-9]\\d{0,2}|${[...NUMBER_WORDS.keys()]
  .sort((a, b) => b.length - a.length)
  .join("|")})`;
// The nukta is decomposed by normalize(), so मजदूर and मज़दूर read the same. Marathi also
// writes मजुरांना/मजुरांची and शेतमजूर (farm labourer). मजुरी and मजदूरी are wages, so
// "३०० मजुरी" is never a count of 300 workers.
const LABOUR =
  "(?:workers?\\b|labou?rers?\\b|hands\\b|मज\\u093C?दूर(?!ी)|(?:शेत)?मज[ुू]र(?!ी)|कामगार)";
const OR = "(?:-|–|,|\\bto\\b|\\bor\\b|\\band\\b|या|किंवा|ते|से|और|आणि|व)";
const WHO = "(?:\\s*(?:male|female|men|women|ladies|gents|महिला|पुरुष|स्त्री|बाई))?";
// "4 workers", "चार महिला कामगार", "3 or 4 workers". Only a count next to a worker word counts.
const COUNT = new RegExp(
  `(?<=^|[\\s(,"'])(${NUMBER})(?:\\s*${OR}\\s*(${NUMBER}))?${WHO}\\s*${LABOUR}`,
  "gu",
);
// A reply that is only numbers, such as "3" or "तीन" after "How many workers?". A dash or
// slash is left out on purpose: "6/1" and "6-1" are dates, not two counts.
const BARE = new RegExp(
  `^${NUMBER}(?:(?:\\s*(?:,|\\bto\\b|\\bor\\b|\\band\\b|या|किंवा|ते|से|और|आणि|व)\\s*|\\s+)${NUMBER})*[.!।]?$`,
  "u",
);
const NUMBER_TOKEN = new RegExp(`${START}${NUMBER}${END}`, "gu");
// Marathi attaches endings: उद्याच, उद्याच्या, आजपासून.
const ENDING = "(?:च्या|चा|ची|चे|च|ही|पासून|साठी|ला)?";
const DAYS = new RegExp(
  [
    "\\b(?<iso>\\d{4}-\\d{2}-\\d{2})\\b",
    `(?<later>\\bday\\s+after\\s+tomm?orr?ow\\b|${START}परवा${ENDING}${END}|${START}परसों?${END})`,
    `(?<next>\\btomm?orr?ow\\b|\\btmrw\\b|${START}उद्या${ENDING}${END}|${START}कल${END})`,
    `(?<now>\\btoday\\b|${START}आज${ENDING}${END})`,
    `(?<weekday>\\b(?:sun|mon|tues|wednes|thurs|fri|satur)days?\\b|${START}(?:रवि|इत|सोम|मंगल|मंगळ|बुध|गुरु|गुरू|बृहस्पति|शुक्र|शनि)वार)`,
  ].join("|"),
  "gu",
);
const WEEKDAYS: [string, number][] = [
  ["sun", 0],
  ["mon", 1],
  ["tue", 2],
  ["wed", 3],
  ["thu", 4],
  ["fri", 5],
  ["sat", 6],
  ["रवि", 0],
  ["इत", 0],
  ["सोम", 1],
  ["मंगल", 2],
  ["मंगळ", 2],
  ["बुध", 3],
  ["गुरु", 4],
  ["गुरू", 4],
  ["बृहस्पति", 4],
  ["शुक्र", 5],
  ["शनि", 6],
];

// One spelling for every rule: Devanagari digits, the nukta and curly apostrophes.
export function normalizeCrewText(text: string) {
  return text
    .normalize("NFC")
    .toLowerCase()
    .replace(/[०-९]/g, (c) => String(c.charCodeAt(0) - 0x966))
    .replace(/[‘’]/g, "'")
    .trim();
}
function numberValue(token: string) {
  return /^\d+$/.test(token) ? Number(token) : NUMBER_WORDS.get(token);
}
// A weekday is its next occurrence after today, always inside the 30-day window.
function nextWeekday(word: string) {
  const target = WEEKDAYS.find(([prefix]) => word.startsWith(prefix))?.[1];
  if (target === undefined) return undefined;
  const today = new Date(workDay()).getUTCDay();
  return workDay((target - today + 7) % 7 || 7);
}

export interface CrewWords {
  // Worker counts written next to a worker word, in reading order.
  counts: number[];
  // Counts when the whole message is only numbers ("3", "तीन", "3 or 4").
  bare: number[];
  // Days in reading order as YYYY-MM-DD. Typed ISO dates are not validated here.
  days: string[];
}
// Reads counts and days from the farmer's own words. It never guesses from other numbers.
export function readCrewWords(text: string): CrewWords {
  const normalized = normalizeCrewText(text);
  const counts: number[] = [];
  for (const match of normalized.matchAll(COUNT))
    for (const token of [match[1], match[2]]) {
      const value = token ? numberValue(token) : undefined;
      if (value) counts.push(value);
    }
  const bare = BARE.test(normalized)
    ? [...normalized.matchAll(NUMBER_TOKEN)]
        .map((match) => numberValue(match[0]))
        .filter((value): value is number => !!value)
    : [];
  const days: string[] = [];
  for (const { groups } of normalized.matchAll(DAYS)) {
    const day = groups?.iso
      ? groups.iso
      : groups?.later
        ? workDay(2)
        : groups?.next
          ? workDay(1)
          : groups?.now
            ? workDay()
            : groups?.weekday
              ? nextWeekday(groups.weekday)
              : undefined;
    if (day) days.push(day);
  }
  return { counts, bare, days };
}

// This only offers a link. Never dispatch based on free text or infer amounts from unrelated numbers.
export function crewHint(text: string) {
  const { counts, days } = readCrewWords(text);
  if (!counts.length) return null;
  // Two counts or two days are two requests: keep the first count and leave the day open.
  const single = new Set(counts).size === 1 && new Set(days).size <= 1;
  const day = single ? days[0] : undefined;
  // The work form only opens on today or tomorrow, so other days are not offered here.
  const when = day && (day === workDay() || day === workDay(1)) ? day : "";
  return { workers: counts[0], when };
}

export function crewTarget(hint: ReturnType<typeof crewHint>) {
  return hint
    ? `/work?workers=${hint.workers}${hint.when ? `&day=${hint.when}` : ""}`
    : "/work";
}
