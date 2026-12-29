"""Read the model's optional closing "Options:" list as short, factual quick replies.

The list is a final line of its own, or the end of the last line after the question, as in
"...what is your soil type? Options: loamy | sandy". A suggestion is advisory text only. A tap
sends it back to the model as the farmer's next message and never starts a booking, report or
any other action. Anything that reads like an action, money, a dosage, a link, contact details
or an identifier is dropped here, and the PWA filters the list again before it shows a chip.
"""

import re
import unicodedata

MAX_OPTIONS = 4
MAX_CHARS = 32
MAX_WORDS = 4
MAX_DIGITS = 4

# A label, then ":", "：" or " -" (an en or em dash also works).
_LABEL = r"(?:options?|choices?|suggestions?|पर्याय|विकल्प)[\s*_]*(?:[:：]|(?<=\s)[-–—])"
# Optional bullet or bold marker, the label, then the options.
_LINE = re.compile(rf"[\s*_•-]*{_LABEL}(?P<value>.*)", re.IGNORECASE)
# Used only when the line has no "|".
_LIST = re.compile(r"\s+/\s+|•|;")
# The same label inside the last line must follow a sentence-ending mark. Markup right after
# that mark and before a space ("**Which crop?** Options:") closes the sentence, so it stays
# in the reply. The match ends where the reply stops.
_INLINE = re.compile(rf"(?<=[?.!।॥:…])(?:[*_]+(?=\s))?(?=[\s*_]*{_LABEL})", re.IGNORECASE)
# One cleaned option that holds a sentence end and more words, as in "no. Then water".
_SENTENCE = re.compile(r"[?.!।॥]\s+\S")
# A bulleted or numbered point, as in "- Water at dawn." or "२. Check the leaves."
_ITEM = re.compile(r"\s*(?:[-*•–—]|[0-9०-९]{1,2}[.)])\s")
_QUESTION = re.compile(r"[?？]")
# The label the prompt asks for. Under it even sentence-sized items are answers to pick from,
# not advice: kept, they showed as a raw "Options: Whiteflies are visible | ..." line.
_ANSWERS = re.compile(r"[\s*_•-]*(?:options?|पर्याय|विकल्प)[\s*_]*[:：]", re.IGNORECASE)

# ZWNJ and ZWJ shape Devanagari conjuncts, so they stay. Other control and format characters
# (zero-width spaces, bidi overrides) are removed.
_JOINERS = "\u200c\u200d"
_DELETE = str.maketrans("", "", '*_`"“”„‟«»‹›')
_BRACKETS = str.maketrans(dict.fromkeys("()[]{}<>【】「」『』〈〉《》⟨⟩", " "))
_EDGES = " -–—•·▪◦‣●○■□►▸'‘’‚‛.,;:!।॥" + _JOINERS
_NUMBERED = re.compile(r"\(?\d{1,2}[.)]\s+")

# Matching ignores case, joiners, the nukta and chandrabindu/anusvara spelling differences.
_FOLD = str.maketrans({"\u200c": None, "\u200d": None, "\u093c": None, "\u0901": "\u0902"})


def _fold(text: str) -> str:
    return unicodedata.normalize("NFKC", text).translate(_FOLD).casefold()


_LINK = re.compile(r"http|://|www\.|[\w\u0900-\u097f-]\.(?:[a-z]{2,}|भारत|संगठन)")
# PAN-like identifiers, also when spaced out (five letters, four digits, one letter).
_ID = re.compile(r"(?<![a-z])[a-z]{5}[\s.-]?\d{4}[\s.-]?[a-z](?![a-z])")
# English words match on letter boundaries, so "10ml" and "Rs500" count but "hours" does not.
_ENGLISH = re.compile(
    r"(?<![a-z])(?:"
    r"book(?:s|ed|ing)?|confirm(?:s|ed|ing|ation)?|approv(?:e|es|ed|ing|al)|"
    r"submi(?:t|ts|tted|tting|ssion)|send(?:s|ing)?|sent|cancel(?:s|led|ed|ling|ing|lation)?|"
    r"pay(?:s|ing|ment|ments)?|paid|loans?|credit(?:s|ed)?|delet(?:e|es|ed|ing|ion)|"
    r"withdr(?:aw|aws|awn|ew|awal)|shar(?:e|es|ed|ing)|call(?:s|ed|ing)?|phones?|"
    r"regist(?:er|ers|ered|ering|ration)|"
    r"rs|inr|rupees?|paise|"
    r"ml|mls|millilit(?:re|er)s?|lit(?:re|er)s?|ltrs?|lts?|gms?|g\s*/\s*l|kgs?|mg|"
    r"percent|per\s*cent"
    r")(?![a-z])"
)
_AMOUNT = re.compile(r"\d\s*[gl](?![a-z])")
# "रु" on its own (रु 500, रु. ५००, ५००रु), not inside words such as गुरुवार or रुजणे.
_RUPEE = re.compile(r"(?<![\u0900-\u0963\u0970-\u097f])रु(?![\u0900-\u0963\u0970-\u097f])")
# Template placeholders echoed back, such as "<answer 1>".
_PLACEHOLDER = re.compile(r"(?:answer|option|choice|उत्तर|पर्याय|विकल्प|जवाब)\s*\d")
# Devanagari words match as substrings, which also covers inflected forms.
_MONEY = "रुपय रुपए रूपय रूपए"
_MEASURES = "मिली मि.ली लीटर लिटर ग्राम किलो प्रतिशत टक्के फ़ीसदी"
_ACTIONS = (
    "बुक पक्का पुष्टि पुष्टी मंजूर मंज़ूर मंजुर भेज पाठव रद्द भुगतान पेमेंट कर्ज ऋण लोन क्रेडिट "
    "हटाएं हटाओ हटाइए हटव डिलीट शेयर शेअर कॉल फ़ोन रजिस्टर पंजीकरण नोंदणी"
)
_TERMS = tuple(_fold(term) for term in f"{_MONEY} {_MEASURES} {_ACTIONS}".split())


def _trim(text: str) -> str:
    text = " ".join(text.split())
    while True:
        trimmed = text.strip(_EDGES)
        numbered = _NUMBERED.match(trimmed)
        if numbered:
            trimmed = trimmed[numbered.end() :]
        if trimmed == text:
            return text
        text = trimmed


def _clean(option: str) -> str:
    text = "".join(
        " " if char.isspace() else char
        for char in unicodedata.normalize("NFKC", option)
        if char.isspace() or char in _JOINERS or not unicodedata.category(char).startswith("C")
    )
    return _trim(_trim(text.translate(_DELETE)).translate(_BRACKETS))


def _oversized(text: str) -> bool:
    return len(text) > MAX_CHARS or len(text.split()) > MAX_WORDS


def _mixed(token: str) -> bool:
    return (
        len(token) >= 6
        and any(char.isalpha() for char in token)
        and any(char.isdigit() for char in token)
    )


def _unsafe(probe: str) -> bool:
    return bool(
        "@" in probe
        or "%" in probe
        or "‰" in probe
        or _LINK.search(probe)
        or sum(char.isdigit() for char in probe) > MAX_DIGITS
        or any(_mixed(token) for token in probe.split())
        or _ID.search(probe)
        or any(unicodedata.category(char) == "Sc" for char in probe)
        or _ENGLISH.search(probe)
        or _AMOUNT.search(probe)
        or _RUPEE.search(probe)
        or any(term in probe for term in _TERMS)
        or _PLACEHOLDER.fullmatch(probe)
    )


def sanitize(option: str) -> str | None:
    """Return the option as a short factual answer for a quick reply, or None to drop it."""
    text = _clean(option)
    if _oversized(text) or not any(char.isalnum() for char in text) or _unsafe(_fold(text)):
        return None
    return text


def _advice(parts: list[str]) -> bool:
    # A sentence after a label is advice, not a list of answers, so it stays in the reply.
    present = [cleaned for cleaned in map(_clean, parts) if cleaned]
    return bool(present) and all(map(_oversized, present))


def _inline(line: str) -> tuple[int, list[str]] | None:
    """Find options that close a line, as in "...soil type? Options: loamy | sandy".

    Return where the reply stops and the raw options, or None when the line has none.
    """
    # Only the last label can open the list, so "Suggestion: ...leaves. Options: a | b" keeps
    # its advice, and one label is parsed however many the line holds.
    cuts = [found.end() for found in _INLINE.finditer(line)]
    if not cuts:
        return None
    match = _LINE.fullmatch(unicodedata.normalize("NFKC", line[cuts[-1] :]))
    # Without a "|" a label inside a line is prose, as in "...today. Options: irrigate or wait."
    if not match or "|" not in match["value"]:
        return None
    parts = match["value"].split("|")
    # More words after a sentence end mean the label sat mid-paragraph, so nothing is cut.
    if any(_SENTENCE.search(_clean(part)) for part in parts):
        return None
    if _advice(parts):
        # Long items under "Options:" leave with their label; other labels stay as advice.
        segment = unicodedata.normalize("NFKC", line[cuts[-1] :])
        return (cuts[-1], []) if _ANSWERS.match(segment) else None
    # A label and pipes mark a list, so the segment leaves the reply even when sanitize() keeps
    # no option, as an options line does. Left in, "Options: Book now | Cancel" would show as
    # raw text with the very answers the filter rejected. Answers that are all sentence-sized
    # read as advice instead, so _advice() above keeps them in the reply.
    return cuts[-1], parts


def _offer(reply: str, parts: list[str]) -> list[str]:
    # Options straight after a point, with no question, are a menu nobody asked for. Live
    # answers did this in about a quarter of chats ("Proceed | Reschedule" under booking
    # advice), so the line is removed and nothing is offered. A request such as "Tell me the
    # crop." is not a list item and keeps its answers.
    last = reply.splitlines()[-1]
    if _ITEM.match(last) and not _QUESTION.search(last):
        return []
    # Deduplicate without case and drop any option that only repeats the reply.
    seen = {_fold(" ".join(reply.split()))}
    options: list[str] = []
    for option in filter(None, map(sanitize, parts)):
        key = _fold(option)
        if key in seen:
            continue
        seen.add(key)
        options.append(option)
        if len(options) == MAX_OPTIONS:
            break
    return options


def _above_question(text: str, lines: list[str]) -> tuple[str, list[str]]:
    """Read an options line written just above the question it answers.

    Live answers sometimes put "Options: a | b" before "What crop are you planting?". The
    question then closes the reply and the options are offered as usual.
    """
    rows = [index for index, line in enumerate(lines) if line.strip()]
    if len(rows) < 2:
        return text, []
    question, above = lines[rows[-1]], rows[-2]
    if not _QUESTION.search(question) or _ITEM.match(question):
        return text, []
    match = _LINE.fullmatch(unicodedata.normalize("NFKC", lines[above]))
    if not match or "|" not in match["value"]:
        return text, []
    parts = match["value"].split("|")
    if _advice(parts):
        return text, []
    reply = "\n".join([*lines[:above], question]).strip()
    return reply, _offer(reply, parts)


def split_reply(text: str) -> tuple[str, list[str]]:
    """Remove trailing options and return the reply with up to four safe suggestions.

    The options are a final line of their own or the end of the last line. Text without them
    comes back unchanged with no suggestions.
    """
    body = text.rstrip()
    lines = body.splitlines()
    if not lines:
        return text, []
    start = len(body) - len(lines[-1])
    # Inline options come first: a line such as "Suggestion: ... What is your soil type?
    # Options: a | b" starts with a label too, but only its end is the list.
    inline = _inline(lines[-1])
    if inline:
        cut, parts = inline
        reply = body[: start + cut].rstrip()
        # A lone mark such as "?" before the label is not a reply.
        if not any(map(str.isalnum, reply)):
            return text, []
        return reply, _offer(reply, parts)
    match = _LINE.fullmatch(unicodedata.normalize("NFKC", lines[-1]))
    if not match:
        return _above_question(text, lines)
    value = match["value"]
    parts = value.split("|") if "|" in value else _LIST.split(value)
    if _advice(parts):
        reply = body[:start].rstrip()
        # Long items under "Options:" are a misused answer list: the line goes, unoffered.
        if reply and "|" in value and _ANSWERS.match(unicodedata.normalize("NFKC", lines[-1])):
            return reply, []
        return text, []
    reply = body[:start].rstrip()
    if not reply:
        return text.strip(), []
    return reply, _offer(reply, parts)
