// Readback and chip formatting. Dates are Indian calendar days stored as YYYY-MM-DD.

// Spoken dates use the weekday and the full month name: abbreviations read badly aloud.
export function spokenDate(day: string, locale: string) {
  return new Intl.DateTimeFormat(locale, {
    weekday: "long",
    day: "numeric",
    month: "long",
    timeZone: "UTC",
  }).format(new Date(day));
}

// A compact date for chip details, for example "Wed, 6 Jan".
export function shortDay(day: string, locale: string) {
  return new Intl.DateTimeFormat(locale, {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(day));
}

// Catalog strings use positional {0}, {1} placeholders so each language keeps its word order.
export function fill(template: string, ...values: (string | number)[]) {
  return template.replace(/\{(\d+)\}/g, (match, index) =>
    index < values.length ? String(values[Number(index)]) : match,
  );
}

// Model replies use a little Markdown. They are shown as paragraphs and lists, spoken
// without symbols and copied as plain text, all from the same parse. Nothing here builds
// HTML: callers render every span as a text node.

/** A run of reply text. `strong` marks **bold** words and headings. */
export type ReplySpan = { text: string; strong?: boolean };
/** One line of a paragraph or list item. Lines of one block are separated by line breaks. */
export type ReplyLine = ReplySpan[];
export interface ReplyItem {
  lines: ReplyLine[];
  // Lists indented under this item. Deeper levels are flattened into these.
  lists: ReplyList[];
}
export interface ReplyList {
  kind: "ul" | "ol";
  items: ReplyItem[];
  // The first number as written ("3." starts at 3) and its digits, so १, २ stay Devanagari.
  start: number;
  devanagari: boolean;
}
export type ReplyBlock = { kind: "p"; lines: ReplyLine[] } | ReplyList;

type ItemRow = {
  type: "item";
  indent: number;
  line: ReplyLine;
  kind: "ul" | "ol";
  number: number;
  devanagari: boolean;
};
type Row =
  | { type: "gap" }
  | { type: "text"; indent: number; line: ReplyLine; heading: boolean }
  | ItemRow;

// "- ", "* " and "– " need a space after them; "•" and its kin are bullets on their own.
const BULLET = /^(?:[-*\u2013](?:\s+|$)|[\u2022\u2023\u25AA\u25CF\u25E6]\s*)/u;
// "1. ", "2) " or "१. ". At most three digits, so a year never starts a list.
const NUMBERED = /^([0-9\u0966-\u096F]{1,3})[.)](?:\s+|$)/u;
const HEADING = /^#{1,6}(?:\s+|$)/;
// A thematic break (---, * * *) or a code fence separates blocks like a blank line.
const BREAK = /^(?:([-*_])(?:\s*\1){2,}|`{3,}.*|~{3,}.*)$/;
const DEVANAGARI_DIGIT = /[\u0966-\u096F]/;
// A sentence already ends here: . ? ! danda, colon and the like, maybe before a closing
// quote or bracket.
const SENTENCE_END = /[.!?:;,\u0964\u0965\u2026]["'\u2019\u201D)\]]*$/u;

function numberOf(digits: string) {
  return Number(
    Array.from(digits, (digit) =>
      DEVANAGARI_DIGIT.test(digit)
        ? String(digit.charCodeAt(0) - 0x0966)
        : digit,
    ).join(""),
  );
}

function numeral(value: number, devanagari: boolean) {
  const digits = String(value);
  return devanagari
    ? digits.replace(/\d/g, (digit) =>
        String.fromCharCode(0x0966 + Number(digit)),
      )
    : digits;
}

// **bold** becomes strong. Other stars are Markdown noise and are dropped, apart from one
// between spaces or digits ("2 * 3"). Backticks and __ are dropped too.
function spans(text: string): ReplyLine {
  const parts = text.replace(/`+|_{2,}/g, "").split(/(\*+)/);
  const bold: number[] = [];
  for (let i = 1; i < parts.length; i += 2)
    if (parts[i].length > 1) bold.push(i);
  // An unpaired ** never turns the rest of the line bold.
  if (bold.length % 2) bold.pop();
  const line: ReplyLine = [];
  let strong = false;
  let run = "";
  const flush = () => {
    if (run) line.push(strong ? { text: run, strong } : { text: run });
    run = "";
  };
  parts.forEach((part, i) => {
    if (i % 2 === 0) run += part;
    else if (bold.includes(i)) {
      flush();
      strong = !strong;
    } else if (
      part.length === 1 &&
      /^(?:\s\s|\d\d)$/.test(`${run.slice(-1)}${parts[i + 1].charAt(0)}`)
    )
      run += part;
  });
  flush();
  while (line.length && !line[0].text.trim()) line.shift();
  while (line.length && !line[line.length - 1].text.trim()) line.pop();
  if (line.length) {
    line[0].text = line[0].text.trimStart();
    line[line.length - 1].text = line[line.length - 1].text.trimEnd();
  }
  return line;
}

function readRow(raw: string): Row | undefined {
  const expanded = raw.replace(/\t/g, "    ");
  let text = expanded.trim();
  if (!text || BREAK.test(text)) return { type: "gap" };
  // A table's |---|---| rule says nothing.
  if (/^[\s|:-]+$/.test(text) && text.includes("|") && text.includes("-"))
    return undefined;
  const indent = expanded.length - expanded.trimStart().length;
  // A table row reads as one line: "Sowing · DAP · 50 kg".
  if (/^\|.*\|/.test(text))
    text = text
      .replace(/^\||\|$/g, "")
      .split("|")
      .map((cell) => cell.trim())
      .filter(Boolean)
      .join(" · ");
  const heading = HEADING.exec(text);
  if (heading) {
    const line = spans(text.slice(heading[0].length).replace(/\s#+$/, ""));
    return line.length
      ? {
          type: "text",
          indent,
          heading: true,
          line: line.map((span) => ({ text: span.text, strong: true })),
        }
      : { type: "gap" };
  }
  const bullet = BULLET.exec(text);
  const numbered = bullet ? null : NUMBERED.exec(text);
  const line = spans(text.slice((bullet ?? numbered)?.[0].length ?? 0));
  if (!line.length) return { type: "gap" };
  if (bullet)
    return {
      type: "item",
      indent,
      line,
      kind: "ul",
      number: 1,
      devanagari: false,
    };
  if (numbered)
    return {
      type: "item",
      indent,
      line,
      kind: "ol",
      number: numberOf(numbered[1]),
      devanagari: DEVANAGARI_DIGIT.test(numbered[1]),
    };
  return { type: "text", indent, heading: false, line };
}

function listFor(row: ItemRow, item: ReplyItem): ReplyList {
  return {
    kind: row.kind,
    items: [item],
    start: row.number,
    devanagari: row.devanagari,
  };
}

function lastItem(list: ReplyList): ReplyItem {
  const item = list.items[list.items.length - 1];
  const sub = item.lists[item.lists.length - 1];
  return sub ? lastItem(sub) : item;
}

// Paragraphs split on blank lines; other line breaks stay line breaks. Consecutive "- ",
// "* ", "•" or "–" lines make a bulleted list and "1." or "1)" lines a numbered one. A
// marker indented under an item nests in it; an indented line continues the item above.
// Heading markers become bold lines; backticks, __ and unpaired ** are dropped.
export function replyBlocks(text: string): ReplyBlock[] {
  const blocks: ReplyBlock[] = [];
  let paragraph: ReplyLine[] | undefined;
  let list: ReplyList | undefined;
  // Where the open list's markers start.
  let margin = 0;
  let gap = false;
  for (const raw of text.split(/\r\n?|\n/)) {
    const row = readRow(raw);
    if (!row) continue;
    if (row.type === "gap") {
      paragraph = undefined;
      gap = true;
      continue;
    }
    if (row.type === "item") {
      paragraph = undefined;
      const item: ReplyItem = { lines: [row.line], lists: [] };
      const parent = list?.items[list.items.length - 1];
      if (list && parent && row.indent >= margin + 2) {
        const sub = parent.lists[parent.lists.length - 1];
        if (sub?.kind === row.kind) sub.items.push(item);
        else parent.lists.push(listFor(row, item));
      } else if (list?.kind === row.kind) {
        // Even after a blank line: items of one kind stay in one list.
        list.items.push(item);
      } else {
        list = listFor(row, item);
        margin = row.indent;
        blocks.push(list);
      }
    } else if (list && !row.heading && row.indent > margin) {
      lastItem(list).lines.push(row.line);
    } else {
      list = undefined;
      if (!paragraph || gap || row.heading) {
        paragraph = [];
        blocks.push({ kind: "p", lines: paragraph });
      }
      paragraph.push(row.line);
    }
    gap = false;
  }
  return blocks;
}

function lineText(line: ReplyLine) {
  return line.map((span) => span.text).join("");
}

function spokenLine(line: ReplyLine) {
  return (
    lineText(line)
      .replace(/^[\s|]+|[\s|]+$/g, "")
      .replace(/[*#`_]+/g, " ")
      // "loamy | sandy" and table cells are read as a list, not as symbols.
      .replace(/\s*\|\s*|\s+\u00B7\s+/g, ", ")
      .replace(/\s+/g, " ")
      .trim()
  );
}

// What the voice says for a model reply: no stars, hashes, bullets or list numbers. Each
// list item, and each line before the last, ends as a sentence so the voice pauses there;
// a line that starts in lower case continues the sentence above it. Plain one-line
// replies are spoken exactly as written.
export function speakable(text: string): string {
  const said: { words: string; item: boolean }[] = [];
  const say = (lines: ReplyLine[], item: boolean) => {
    let words = "";
    for (const line of lines) {
      const next = spokenLine(line);
      if (!next) continue;
      if (words && /^\p{Ll}/u.test(next)) {
        words += ` ${next}`;
        continue;
      }
      if (words) said.push({ words, item });
      words = next;
    }
    if (words) said.push({ words, item });
  };
  const list = (block: ReplyList) =>
    block.items.forEach((item) => {
      say(item.lines, true);
      item.lists.forEach(list);
    });
  for (const block of replyBlocks(text))
    if (block.kind === "p") say(block.lines, false);
    else list(block);
  return said
    .map(({ words, item }, i) =>
      (item || i < said.length - 1) && !SENTENCE_END.test(words)
        ? `${words}.`
        : words,
    )
    .join(" ");
}

// A model reply for the clipboard: no ** or # markers, bullets as "- ", numbered items
// renumbered from where the list starts, blocks separated by a blank line.
export function plainReply(text: string): string {
  const rows: string[] = [];
  const add = (list: ReplyList, depth: number) =>
    list.items.forEach((item, i) => {
      const marker =
        list.kind === "ol"
          ? `${numeral(list.start + i, list.devanagari)}. `
          : "- ";
      const indent = "  ".repeat(depth);
      item.lines.forEach((line, j) =>
        rows.push(
          `${indent}${j ? " ".repeat(marker.length) : marker}${lineText(line)}`,
        ),
      );
      item.lists.forEach((sub) => add(sub, depth + 1));
    });
  replyBlocks(text).forEach((block, i) => {
    if (i) rows.push("");
    if (block.kind === "p") rows.push(...block.lines.map(lineText));
    else add(block, 0);
  });
  return rows.join("\n");
}
