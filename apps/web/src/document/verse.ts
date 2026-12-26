import { median, middleOf, widthOf } from './geometry.ts';
import type { Row } from './layout.ts';
import { endsSentence, enumerator, isMonospaced, isRightToLeft } from './text.ts';

/** A line whose end was set by the author and not by the margin. */
export type VerseLine = {
  /** The first line of a stanza or speech. */
  opens: boolean;
  /** The rest of a line that was too long for the page. It has no line of its own. */
  goesOn: boolean;
  /** Distance from the left edge of its poem, in units of the type size. */
  indent: number;
};

/** The rows of one column that follow each other, with nothing between them. */
export type VerseColumn = {
  rows: readonly Row[];
  /** Pictures end a row before the margin does, so each has an edge of its own. */
  edgeOf: (row: Row) => number;
  /** Rows that have another meaning, such as list items and titles. */
  isOther: (row: Row) => boolean;
  /** Usual distance between lines, in units of the type size. */
  pitch: number;
};

/** Between lines of prose, the next word never had room. In verse it mostly did. */
const [linesOfPoem, openEnds] = [3, 2];
/** Printed books open "’Tis" and "’Twas" with the mark that closes a quotation, and some languages open quotations with it. */
const capitalStart = /^(?:[\s"'“‘«„([\]—–-]*(?:[\p{Lu}\d]|$)|[\s"'“”‘’‚„«»([\]—–-]*\p{Lu})/u;
const isRecognized = ({ segments }: Row) => segments[0]!.pieces[0]!.run.origin === 'ocr';
const wordsIn = (text: string) => text.match(/[\p{L}\p{N}]+/gu)?.length ?? 0;
const firstWord = ({ box, text }: Row) => widthOf(box) * text.split(' ', 1)[0]!.length / Math.max(1, text.length);

/** Whether the first word of the next line would have fitted on this one. */
function hasRoom(row: Row, next: Row, edge: number) {
  // Widths of recognized words are estimates.
  const spare = isRecognized(row) ? 1.2 : 0.5;
  return row.box[2] + row.size * (0.25 + spare) + firstWord(next) < edge;
}

const isItalic = ({ segments }: Row) => segments.every(({ pieces }) => pieces.every(({ run }) => run.italic === true));

/** Only such lines can be verse at all. The entries of an index or a contents list end with numbers. */
function mayBeVerse(row: Row, { isOther }: VerseColumn) {
  const { text, segments } = row;
  return !isOther(row) && segments.length <= 2 && /\p{L}{2}/u.test(text) && !/[\d.·…]\s?\d*$/u.test(text.replace(/[^.]\.$/, '')) && !enumerator.test(text) &&
    !isMonospaced(row) && !isRightToLeft(text) && !/[=<>≤≥⩽⩾∼+∑∫]/.test(text);
}

type Run = { from: number; to: number };

/** Stretches in which most lines end before they have to, from the first such line to the last. */
function findRuns(column: VerseColumn): Run[] {
  const { rows, edgeOf, pitch } = column;
  const isApart = (index: number) => middleOf(rows[index + 1]!.box) - middleOf(rows[index]!.box) > rows[index]!.size * Math.max(3.4, pitch * 2.8);
  const able = rows.map((row) => mayBeVerse(row, column));
  const isShort = rows.map((row, index) => rows[index + 1] !== undefined && hasRoom(row, rows[index + 1]!, edgeOf(row)));
  const runs: Run[] = [];
  let from = 0;
  while (from < rows.length) {
    if (!able[from] || !isShort[from]) {
      from += 1;
      continue;
    }
    // A long line of verse fills its row, but the lines after it are short again and open with a capital.
    const goesOn = (index: number): boolean => able[index + 1] === true && !isApart(index) && (isShort[index]! ||
      [1, 2, 3].some((ahead) => able[index + ahead] === true && isShort[index + ahead]! && [...Array(ahead).keys()].every((step) =>
        able[index + step + 1] === true && (capitalStart.test(rows[index + step + 1]!.text) || isTurnover(rows, index + step + 1)))));
    let to = from;
    while (goesOn(to)) to += 1;
    runs.push({ from, to });
    from = to + 1;
  }
  return runs;
}

/** The end of a line of verse that was too long, set further in than any line around it. */
function isTurnover(rows: readonly Row[], index: number) {
  const [before, row] = [rows[index - 1], rows[index]!];
  return before !== undefined && /^[\s"'“”‘’(—–-]*\p{Ll}/u.test(row.text) && !endsSentence(before.text) && row.box[0] > before.box[0] + row.size * 0.8 &&
    row.box[2] < before.box[2] - row.size;
}

/** What belongs to the prose around a poem: the end of the paragraph before it and the start of the one after it. */
function trim({ from, to }: Run, { rows, edgeOf }: VerseColumn): Run {
  let [first, last] = [from, to];
  const before = rows[from - 1];
  const isClose = before && middleOf(rows[from]!.box) - middleOf(before.box) < before.size * 1.8;
  const isLastLine = isClose && !hasRoom(before, rows[from]!, edgeOf(before));
  const second = rows[from + 1];
  const poemIsSetApart = second !== undefined && (Math.abs(second.box[0] - rows[from]!.box[0]) > second.size * 0.7 || middleOf(second.box) - middleOf(rows[from]!.box) > second.size * 1.8 || isItalic(second) !== isItalic(rows[from]!));
  if (isLastLine && (!capitalStart.test(rows[from]!.text) || (poemIsSetApart && !endsSentence(before.text)))) first += 1;
  const next = rows[to + 1];
  if (last > first && next && !hasRoom(rows[last]!, next, edgeOf(rows[last]!)) && !capitalStart.test(next.text)) last -= 1;
  return { from: first, to: last };
}

/** The term of a glossary, or a name with what was said or done. */
const opensWithTerm = (row: Row) => !row.bold && row.segments[0]!.pieces[0]!.run.bold === true && row.segments[0]!.opensEntry !== true;

type Evidence = { lines: number; open: number; ownOpen: number; broken: boolean; capitals: number; words: number; ragged: number; letters: number };

function weigh(rows: readonly Row[], edgeOf: VerseColumn['edgeOf']): Evidence | null {
  // Names of speakers and titles are all in capitals, whose first letter says nothing.
  const own = rows.filter(({ text }, index) => !isTurnover(rows, index) && /\p{Ll}/u.test(text));
  if (own.length === 0) return null;
  const edge = Math.max(...rows.map(({ box }) => box[2]));
  return {
    lines: own.length,
    open: rows.slice(1).filter((next, index) => hasRoom(rows[index]!, next, edgeOf(rows[index]!)) && !endsSentence(rows[index]!.text)).length,
    // Prose set narrower than its column has room everywhere, but not against its own longest line.
    ownOpen: rows.slice(1).filter((next, index) => hasRoom(rows[index]!, next, edge)).length,
    broken: rows.some(({ text }) => /\p{L}[-\u2010\u00AD]$/u.test(text)),
    capitals: own.filter(({ text }) => capitalStart.test(text)).length / own.length,
    words: median(own.map(({ text }) => wordsIn(text))),
    ragged: median(own.map(({ box, size }) => (edge - box[2]) / size)),
    letters: median(own.map(({ text }) => text.length)),
  };
}

/**
 * Lines with room for the next word that end inside a sentence. Capitals at the start of the
 * lines make few of them enough. Without capitals, nearly all lines have to end early and at
 * very different places.
 */
function isPoem({ lines, open, ownOpen, broken, capitals, words, ragged, letters }: Evidence) {
  if (lines < linesOfPoem || open < openEnds || words < 2 || letters < 9) return false;
  if (capitals >= 0.85) return open >= (lines - 1) * 0.25;
  return lines >= 4 && words >= 3 && !broken && open >= (lines - 1) * 0.6 && ownOpen >= (lines - 1) * 0.5 && ragged >= 3;
}

const openingWord = (text: string) => /^[^\p{L}]*(\p{Lu}(?!\p{Lu})[\p{L}'’]*)/u.exec(text)?.[1]?.toLowerCase();
const [linesWithCapitals, forcedCapitals] = [4, 2];

/** Lists of works, people and offices, whose lines often open with a capital by chance. */
function holdsNames(rows: readonly Row[]) {
  const inside = rows.flatMap(({ text }) => text.match(/\p{L}[\p{L}'’]*/gu)?.slice(1) ?? []);
  return inside.filter((word) => /^\p{Lu}/u.test(word)).length > inside.length * 0.25;
}

/**
 * Stretches of lines that all open with a capital, some of them inside a sentence and with a word
 * that the document mostly writes small, such as "And" after a comma. Only the start of a line of
 * verse explains that. It also shows poems whose long lines leave no room and whose short lines end a sentence.
 */
function findCapitalRuns(column: VerseColumn, smallWords: ReadonlySet<string>): Run[] {
  const { rows, pitch } = column;
  const isApart = (index: number) => middleOf(rows[index]!.box) - middleOf(rows[index - 1]!.box) > rows[index]!.size * Math.max(3.4, pitch * 2.8);
  const isClose = (index: number) => middleOf(rows[index]!.box) - middleOf(rows[index - 1]!.box) < rows[index]!.size * pitch * 1.35;
  const isLine = rows.map((row, index) => mayBeVerse(row, column) && (capitalStart.test(row.text) || (index > 0 && isTurnover(rows, index))));
  const runs: Run[] = [];
  for (let from = 0; from < rows.length; from += 1) {
    if (!isLine[from]) continue;
    let to = from;
    while (isLine[to + 1] && !isApart(to + 1)) to += 1;
    // A paragraph that begins right below the poem also opens with a capital.
    const runsInto = (index: number) => rows[index + 1] !== undefined && isClose(index + 1) && !endsSentence(rows[index]!.text) && !capitalStart.test(rows[index + 1]!.text) && !isTurnover(rows, index + 1);
    const run = { from, to: runsInto(to) && to > from && endsSentence(rows[to - 1]!.text) ? to - 1 : to };
    const isForced = (row: Row, before: Row | undefined) => before !== undefined && /[\p{L},][’']?$/u.test(before.text) && smallWords.has(openingWord(row.text) ?? '');
    const own = rows.slice(run.from, run.to + 1);
    const forced = own.filter((row, index) => isForced(row, own[index - 1])).length;
    const isInProse = (run.to === to && runsInto(to)) || (from > 0 && isClose(from) && !endsSentence(rows[from - 1]!.text));
    if (!isInProse && !holdsNames(own) && own.length >= linesWithCapitals && forced >= Math.max(forcedCapitals, (own.length - 1) * 0.2) && median(own.map(({ text }) => wordsIn(text))) >= 2) runs.push(run);
    from = to;
  }
  return runs;
}

/** Words that the document mostly writes with a small letter. Names, also of publishers and places, have a capital inside a line as well. */
function findSmallWords(columns: readonly VerseColumn[]) {
  const counts = new Map<string, number>();
  for (const { text } of columns.flatMap(({ rows }) => rows)) {
    for (const [index, word] of (text.match(/\p{L}[\p{L}'’]*/gu) ?? []).entries()) {
      const isSmall = /^\p{Ll}/u.test(word);
      if (isSmall || index > 0) counts.set(word.toLowerCase(), (counts.get(word.toLowerCase()) ?? 0) + (isSmall ? 1 : -1));
    }
  }
  return new Set([...counts].filter(([, count]) => count > 0).map(([word]) => word));
}

/** The same for one or two lines, in a document that is mostly verse. */
const isPartOfPoem = ({ capitals, open, lines }: Evidence) => capitals === 1 && (lines <= 2 || open > 0);

function placeLines(rows: readonly Row[], { pitch }: VerseColumn, found: Map<Row, VerseLine>) {
  const left = Math.min(...rows.map(({ box }) => box[0]));
  // Centred lines begin anywhere. Their left edges say nothing.
  const middles = rows.map(({ box }) => (box[0] + box[2]) / 2);
  const isCentred = rows.length >= 3 && Math.max(...middles) - Math.min(...middles) < rows[0]!.size * 0.6 && new Set(rows.map(({ box, size }) => Math.round(box[0] / size))).size > rows.length / 2;
  const edge = Math.max(...rows.map(({ box }) => box[2]));
  const usesCapitals = rows.filter(({ text }) => capitalStart.test(text)).length >= rows.length * 0.8;
  /** A small letter after the longest line, where every line opens with a capital, is the rest of that line. */
  const isRest = (row: Row, before: Row) => usesCapitals && /^\p{Ll}/u.test(row.text) && !endsSentence(before.text) && !hasRoom(before, row, edge);
  for (const [index, row] of rows.entries()) {
    const before = rows[index - 1];
    const spaced = before !== undefined && middleOf(row.box) - middleOf(before.box) > row.size * pitch * 1.35;
    const opensSpeech = row.segments[0]!.opensEntry === true;
    const restyled = before !== undefined && (isItalic(row) !== isItalic(before) || Math.max(row.size, before.size) > Math.min(row.size, before.size) * (isRecognized(row) ? 1.3 : 1.12));
    found.set(row, {
      opens: !before || spaced || opensSpeech || restyled, goesOn: !spaced && (isTurnover(rows, index) || (before !== undefined && isRest(row, before))),
      indent: isCentred ? 0 : Math.round((row.box[0] - left) / row.size * 2) / 2,
    });
  }
}

/** Lines with space around each of them are paragraphs of one line. */
function hasStanza(rows: readonly Row[], column: VerseColumn) {
  const lines = new Map<Row, VerseLine>();
  placeLines(rows, column, lines);
  return rows.filter((row) => !lines.get(row)!.opens).length >= rows.length * 0.3;
}

/** The first line of a paragraph can end early before a long word. */
const goesOnAsProse = (last: Row, next: Row | undefined) => next !== undefined && /^\p{Ll}/u.test(next.text) && middleOf(next.box) - middleOf(last.box) < next.size * 1.8;

/**
 * Pages that go on in the same kind of text help to judge the lines that prove nothing, such as the
 * longest ones. Where nearly every line of a document opens with a capital, less proof is enough.
 */
const [mostlyVerse, someVerse, mostlyCapitals, enoughRows] = [0.5, 0.1, 0.75, 40];

function isMostlyVerse(columns: readonly VerseColumn[], found: ReadonlyMap<Row, VerseLine>, isPlay: boolean) {
  const all = columns.reduce((total, { rows }) => total + rows.length, 0);
  if (found.size >= all * mostlyVerse) return true;
  const written = columns.flatMap(({ rows }) => rows).filter(({ text }) => /\p{Ll}/u.test(text));
  return (isPlay || found.size >= all * someVerse) && written.length >= enoughRows && written.filter(({ text }) => capitalStart.test(text)).length >= written.length * mostlyCapitals;
}

/** In a book of verse, lines in a row that all open with a capital are verse, and so is what stands between two others. */
function fillGaps(column: VerseColumn, found: Map<Row, VerseLine>) {
  const { rows, pitch } = column;
  const isVerse = (index: number) => rows[index] !== undefined && found.has(rows[index]);
  const isClose = (index: number) => index > 0 && index < rows.length && middleOf(rows[index]!.box) - middleOf(rows[index - 1]!.box) < rows[index]!.size * pitch * 1.35;
  const isLine = (index: number) => !isVerse(index) && mayBeVerse(rows[index]!, column) && (capitalStart.test(rows[index]!.text) || isTurnover(rows, index));
  for (let from = 0; from < rows.length; from += 1) {
    if (isVerse(from) || !isLine(from)) continue;
    let to = from;
    while (to + 1 < rows.length && isLine(to + 1) && isClose(to + 1)) to += 1;
    const isWhole = to + 1 >= rows.length || isVerse(to + 1) || !isClose(to + 1);
    const isJoined = (isVerse(from - 1) && isClose(from)) || (isVerse(to + 1) && isClose(to + 1));
    if (isWhole && (to > from || isJoined)) for (let index = from; index <= to; index += 1) found.set(rows[index]!, { opens: false, goesOn: false, indent: 0 });
    from = to;
  }
  // Placed again as a whole, so that a stanza found in pieces is one.
  for (let from = 0; from < rows.length; from += 1) {
    if (!isVerse(from)) continue;
    let to = from;
    while (isVerse(to + 1)) to += 1;
    placeLines(rows.slice(from, to + 1), column, found);
    from = to;
  }
}

/**
 * Finds poems, songs and drama in verse, also between paragraphs of prose. Everything else is
 * prose, whose line ends mean nothing. The speeches of a play can be too short to prove anything.
 */
export function findVerse(columns: readonly VerseColumn[], isPlay = false): Map<Row, VerseLine> {
  const found = new Map<Row, VerseLine>();
  const open: { rows: readonly Row[]; column: VerseColumn }[] = [];
  for (const column of columns) {
    for (const run of findRuns(column)) {
      const { from, to } = trim(run, column);
      const rows = column.rows.slice(from, to + 1);
      if (rows.length === 0) continue;
      if (rows.filter(opensWithTerm).length > rows.length * 0.4) continue;
      const evidence = weigh(rows, column.edgeOf);
      if (!evidence) continue;
      if (isPoem(evidence) && hasStanza(rows, column)) {
        placeLines(rows, column, found);
      } else if (isPartOfPoem(evidence) && !goesOnAsProse(rows.at(-1)!, column.rows[to + 1])) open.push({ rows, column });
    }
  }
  const smallWords = findSmallWords(columns);
  for (const column of columns) {
    const { rows } = column;
    for (const { from, to } of findCapitalRuns(column, smallWords)) {
      const own = rows.slice(from, to + 1);
      if (own.every((row) => found.has(row)) || own.filter(opensWithTerm).length > own.length * 0.4 || !hasStanza(own, column)) continue;
      placeLines(own, column, found);
    }
  }
  if (isMostlyVerse(columns, found, isPlay)) {
    for (const { rows, column } of open) placeLines(rows, column, found);
    for (const column of columns) fillGaps(column, found);
  }
  return found;
}
