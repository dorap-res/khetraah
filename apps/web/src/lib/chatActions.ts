import {
  crewHint,
  normalizeCrewText,
  readCrewWords,
  workDay,
} from "./crewPlan";
import type { CrewDraft } from "@/components/ChatSession";

// Devanagari has no \b, so a letter or mark next to a word means "inside another word".
const START = "(?<![\\p{L}\\p{M}])";
const END = "(?![\\p{L}\\p{M}])";

// Questions and refusals are not requests: "how many workers per acre", "प्रति एकड़ कितने
// मजदूर चाहिए", "उद्या ४ कामगार नाही लागणार". क्या, काय and का stay out on purpose: they
// also open polite requests ("क्या कल 4 मज़दूर मिलेंगे"), like English "can I get…".
const NOT_A_REQUEST = new RegExp(
  [
    "\\?",
    "\\b(?:how|why|what|cancel|not)\\b|n't\\b",
    "नहीं|नको|कसे|कैसे",
    `${START}(?:कितन[ाीे]|किती|क्यों|कशाला|नाहीत?)${END}`,
  ].join("|"),
  "iu",
);
// A worker word with a verb of wanting or booking. मजुरी and मजदूरी are wages, not workers.
const CREW_WORDS = new RegExp(
  [
    "\\b(?:book|find|request|hire|need|plan|arrange)\\b.*\\b(?:crew|workers?|labou?rers?)\\b",
    "(?:मज[ुू]र(?!ी)|मज\\u093C?दूर(?!ी)|कामगार|टोळी).*(?:हवे|पाहिजे|चाहिए|बुक)",
    "(?:बुक|चाहिए).*(?:मज[ुू]र(?!ी)|मज\\u093C?दूर(?!ी)|कामगार)",
  ].join("|"),
  "iu",
);

// Only user-authored turns can start a request. The model never selects an operation.
export function wantsCrew(text: string) {
  // A complaint about a crew is a report, never a new request for one.
  if (wantsReport(text)) return false;
  const words = normalizeCrewText(text);
  // "No problem, send 4 workers" is a request: idioms are removed before the negation check.
  if (NOT_A_REQUEST.test(complaintWords(text))) return false;
  return !!crewHint(text) || CREW_WORDS.test(words);
}
export function wantsCancel(text: string) {
  return /\bcancel\b.*\b(?:booking|request|workers?|crew)\b|(?:बुकिंग|विनंती|अनुरोध).*रद्द/iu.test(
    text,
  );
}
const STATUS = new RegExp(
  [
    "\\b(?:my bookings|my (?:crew )?requests|crew status|booking status|check (?:my )?(?:crew|booking|request))\\b",
    "विनंत्या",
    "बुकिंग.*(?:स्थिती|स्थिति|स्टेटस)",
    // Only the whole phrase: "मेरे मज़दूर अनुरोध" (the Hindi label), "मेरी बुकिंग दिखाओ",
    // "माझी विनंती". "मेरा अनुरोध है कि…" and "माझी विनंती आहे की…" are polite requests.
    "^(?:मेरे|मेरी)\\s+(?:मज\\u093C?दूर\\s+)?(?:अनुरोध|बुकिंग)(?:\\s+(?:दिखाओ|दिखाएं|दिखाएँ|दिखाइए|दिखाइये|देखें|देखो))?[\\s.!?।]*$",
    "^माझी\\s+(?:कामगार\\s+)?विनंती(?:\\s+(?:पहा|बघा|दाखवा))?[\\s.!?।]*$",
    // "अनुरोध की स्थिति", "माझ्या कामगार विनंतीची स्थिती". Anchored, so loan, KCC or insurance
    // applications ("लोन अनुरोध की स्थिति", "विमा विनंती अर्जाची स्थिती") stay with the assistant.
    "^(?:(?:कृपया|please)\\s+)?(?:(?:मेरे|मेरी|माझ्या|माझी)\\s+)?(?:(?:सभी|सारे|सर्व)\\s+)?(?:(?:मज\\u093C?दूर|कामगार)\\S*\\s+(?:(?:के|च्या)\\s+)?)?(?:अनुरोध|बुकिंग|विनंती)\\S*(?:\\s+(?:की|का|के|ची|चा|चे|च्या))?\\s+(?:स्थिति|स्थिती|स्टेटस)",
  ].join("|"),
  "iu",
);
export function wantsStatus(text: string) {
  return wantsCancel(text) || STATUS.test(normalizeCrewText(text));
}
// Forecast words. The Marathi पावसा- forms, वर्षा, पूर्वानुमान and बरसात count as whole
// words only: पावसाळ्यात is "in the monsoon" and वर्षाचे is "of the year".
const WEATHER = new RegExp(
  [
    "\\b(?:weather|forecast|rainfall|rain)\\b",
    "हवामान|पाऊस|मौसम|बारिश",
    `${START}(?:पावसा(?:चा|ची|चे|ने|त|ला)?|वर्षा|पूर्वानुमान|बरसात)${END}`,
  ].join("|"),
  "iu",
);
export function wantsWeather(text: string) {
  return WEATHER.test(normalizeCrewText(text));
}
// Requests another screen carries out: deleting data and loans. Sent to the model, they came
// back with invented settings pages, workers sent to Finance and promises such as "all your
// data will be deleted at once", so the app answers them itself and links the screen.
const NOT_WANTED = new RegExp(
  `\\b(?:not|no|never|don't|do not)\\b|${START}(?:नहीं|नको|नाही|मत)${END}`,
  "iu",
);
const DATA_REQUEST = new RegExp(
  [
    "\\b(?:delete|erase|remove|wipe)\\b.*\\b(?:data|information|details|history|account|records?)\\b",
    "\\b(?:withdraw|revoke)\\b.*\\b(?:consent|permission)\\b",
    "(?:डेटा|डाटा|जानकारी|माहिती|खाता|खाते|रिकॉर्ड).*(?:हटा|हटव|डिलीट|मिटा|मिटव|काढून टाक)",
    "(?:हटा|हटव|डिलीट|मिटा|मिटव).*(?:डेटा|डाटा)",
  ].join("|"),
  "iu",
);
const LOAN_REQUEST = new RegExp(
  [
    "\\b(?:apply|need|want|get|take|arrange)\\b.*\\b(?:loan|kcc)\\b",
    "\\b(?:loan|kcc)\\b.*\\b(?:apply|application)\\b",
    "(?:लोन|ऋण|कर्ज|क्रेडिट कार्ड).*(?:आवेदन|अर्ज|चाहिए|हवे|हवं|पाहिजे|दिलवा|दिला|कर दो|कर दें|करा|मिळव)",
  ].join("|"),
  "iu",
);
export function wantsSection(text: string): "privacy" | "finance" | null {
  if (wantsReport(text)) return null;
  const words = normalizeCrewText(text);
  if (NOT_WANTED.test(words)) return null;
  if (DATA_REQUEST.test(words)) return "privacy";
  if (LOAN_REQUEST.test(words)) return "finance";
  return null;
}
function validDay(day: string) {
  return (
    day >= workDay() &&
    day <= workDay(29) &&
    Number.isFinite(Date.parse(day)) &&
    new Date(day).toISOString().startsWith(day)
  );
}
// Answers fill the draft deterministically: counts next to a worker word or a reply that is
// only a number, and today, tomorrow, the day after, a weekday or a typed YYYY-MM-DD date.
export function readPlan(text: string, prior: CrewDraft = {}): CrewDraft {
  const words = readCrewWords(text);
  const counts = words.counts.length ? words.counts : words.bare;
  const days = [...new Set(words.days)];
  const count = counts[0] ?? prior.count;
  // Two counts or two days are two requests. Keep the first count and ask for the day
  // instead of mixing them. A message that names no day leaves the chosen day alone.
  if (new Set(counts).size > 1 || days.length > 1)
    return { ...prior, count, day: days.length ? undefined : prior.day };
  const day = days[0];
  return {
    ...prior,
    count,
    day: day ? (validDay(day) ? day : undefined) : prior.day,
  };
}

// "No problem, book 4 workers", "any problem if…" or a weather report is not a complaint.
const NOT_A_COMPLAINT = new RegExp(
  [
    "\\b(?:no|not\\s+a|not\\s+any|without\\s+any|without)\\s+(?:problems?|issues?)\\b",
    "\\b(?:any\\s+)?(?:problems?|issues?)\\s+if\\b",
    "\\b(?:weather|forecast|rain|soil|market|price|mandi|crop)\\s+reports?\\b",
    "कोई\\s+(?:समस्या|दिक्कत|बात)\\s+नहीं",
    "(?:काही|कोणतीही)\\s+समस्या\\s+नाही",
    "(?:(?:काही|कोणतीही)\\s+)?हरकत\\s+नाही",
  ].join("|"),
  "giu",
);
const COMPLAINT = new RegExp(
  [
    "\\breport(?:s|ed|ing)?\\b",
    "\\bcomplain(?:s|t|ts|ed|ing)?\\b",
    "\\bgrievances?\\b",
    "\\bissues?\\b",
    "\\bproblems?\\b",
    "\\bun(?:der)?paid\\b",
    "\\bunsafe\\b",
    "\\bharass",
    "\\babus(?:e|ed|es|ing|ive)\\b",
    "\\binjur(?:ed|y|ies)\\b",
    "(?:\\bnot|n't|\\bnever)\\s+(?:(?:been|being|be|get|got|gotten|getting|yet)\\s+)*paid\\b",
    `${START}(?:तक्रार|शिकायत|समस्या|असुरक्षित|जखमी|घायल)`,
    `${START}पैस[ेा]\\s+(?:नहीं|नाही)`,
    `${START}(?:पगार|मजुरी|मज\\u093C?दूरी)\\s+(?:नाही|नहीं)`,
    "मिळाल[ीेा]\\s+नाही",
  ].join("|"),
  "iu",
);
const LABOUR = new RegExp(
  [
    "\\bcrews?\\b",
    "\\bworkers?\\b",
    "\\blabou?r(?:ers?|s)?\\b",
    "\\bwages?\\b",
    "\\bpay\\b",
    // मज[ुू]र covers मजूर, the Marathi oblique मजुरांना/मजुराला and मजुरी (wages);
    // शेतमजूर is a farm labourer.
    `${START}(?:(?:शेत)?मज[ुू]र|कामगार|मज\\u093C?दूर|पगार|टोळी|पथक|टोली)`,
    // दल alone: दलाल (broker) and दलहन (pulses) are not crews.
    `${START}दल${END}`,
  ].join("|"),
  "iu",
);
// "Safety" is a labour word unless the message is about a farm input such as a pesticide.
const SAFETY = /\bsafety\b/iu;
const FARM_INPUT = new RegExp(
  [
    "\\b(?:pesticides?|insecticides?|herbicides?|fungicides?|weedicides?|chemicals?|fertili[sz]ers?|urea|spray(?:s|ed|ing)?)\\b",
    `${START}(?:कीटनाशक|कीटकनाशक|रसायन|छिड\\u093Cकाव|फवारणी)`,
    `${START}(?:खाद|खत|दवा)${END}`,
  ].join("|"),
  "iu",
);
// The whole message asks to report something, without naming a crop or seed problem.
const ASK_TO_REPORT = new RegExp(
  [
    "^(?:(?:please|pls|i|i'd|i'm|am|would|want|need|like|wish|going|have|to|can|could|you|help|me|how|do|where|let|a|an|my)\\s+)*" +
      "(?:report\\s+(?:a\\s+|an\\s+)?(?:problem|issue|complaint|grievance)|" +
      "(?:file|make|raise|lodge|register|submit|log)\\s+(?:a\\s+|an\\s+|my\\s+)?(?:complaint|grievance|report)|" +
      "complain|complaint|grievance)" +
      "(?:\\s+please)?[\\s.!?।]*$",
    "^(?:(?:मला|मुझे|मुझको|मैं|मी|माझी|मेरी|एक|कृपया|हमें|आम्हाला)\\s+)*" +
      "(?:(?:तक्रार|शिकायत)(?:\\s+(?:करायची|करावयाची|करायचीय|नोंदवायची|नोंदवा|नोंदवणे|द्यायची|करा|करणे|करनी|करना|करें|करूँ|करूं|करवानी|दर्ज|लिखवानी|लिखानी|आहे|है|हैं|चाहता|चाहती|हूँ|हूं))*" +
      // "समस्या दर्ज करें" is the Hindi "Report a problem" label.
      "|समस्या(?:\\s+(?:सांगायची|कळवायची|कळवा|नोंदवायची|नोंदवा|बतानी|बताना|बताएं|बताएँ|बताइए|दर्ज|करनी|करना|करें|करो|आहे|है))+)" +
      "[\\s.!?।]*$",
  ].join("|"),
  "iu",
);
function complaintWords(text: string) {
  return normalizeCrewText(text).replace(NOT_A_COMPLAINT, " ");
}
// Only the farmer's own words open a report draft. A complaint needs a complaint word and a
// labour word, so crop, seed and pest problems stay with the assistant. A question still
// opens the draft: it is only an editable draft, and nothing is sent without review.
export function wantsReport(text: string) {
  const words = complaintWords(text);
  if (ASK_TO_REPORT.test(words)) return true;
  if (!COMPLAINT.test(words)) return false;
  return LABOUR.test(words) || (SAFETY.test(words) && !FARM_INPUT.test(words));
}
// Words that say what happened pre-fill the report draft, however few they are: Marathi
// "कामगारांना पगार मिळाला नाही" is a whole complaint. A bare request to report ("I want to
// complain", "तक्रार नोंदवा", "समस्या दर्ज करें") asks the farmer to describe it instead.
export function reportDetail(text: string) {
  return wantsReport(text) && !ASK_TO_REPORT.test(complaintWords(text));
}
