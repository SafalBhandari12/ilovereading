import { median, middleOf } from './geometry.ts';
import type { Frame } from './geometry.ts';
import type { Piece } from './layout.ts';
import { endsSentence } from './text.ts';

type PageText = { frame: Frame; pieces: readonly Piece[] };
type Token = { piece: Piece; prefix: string; value: number };
/** Numbers below each other at one edge of the text, from top to bottom. */
type Strip = { page: number; prefix: string; tokens: Token[]; left: number; right: number; /** Printed lines from each number to the next. */ lines: number[] };
/** Where a page shows such numbers, and by how much they rise. */
type Place = { prefix: string; step: number; left: number; right: number };
/** A number at such a place, with the printed line that it stands at, counted through the whole document. */
type Mark = Token & { page: number; line: number };
type Line = { page: number; height: number; size: number; text: string; right: number; /** A text can begin here: the top of a page, or a line behind a gap or in another size. */ opens: boolean };

const numberOf = /^(?:(\p{Lu}{2,6})\s?)?(\d{1,5})$/u;
/** Editions of verse number every fifth or tenth line. Smaller steps than this can be chance. */
const smallestStep = 4;
/** Lines in a row that are each numbered, before that is more than a short list. */
const enoughLines = 5;

const levelWith = (a: Piece, b: Piece) => Math.abs(middleOf(a.box) - middleOf(b.box)) < Math.max(a.size, b.size) * 0.5;

function readTokens(pieces: readonly Piece[]): Token[] {
  return pieces.flatMap((piece) => {
    const found = numberOf.exec(piece.text.trim());
    return found ? [{ piece, prefix: found[1] ?? '', value: Number(found[2]) }] : [];
  });
}

/** Numbers that share the edge on one side. */
function alignAt(tokens: readonly Token[], side: 0 | 2): Token[][] {
  const groups: Token[][] = [];
  for (const token of tokens) {
    const group = groups.find(([first]) => first!.prefix === token.prefix && Math.abs(first!.piece.box[side] - token.piece.box[side]) < token.piece.size * 0.5);
    if (group) group.push(token);
    else groups.push([token]);
  }
  return groups.filter(({ length }) => length > 1);
}

/** Numbers one below the other, from top to bottom. They mostly end at one edge, whatever their length. */
function alignTokens(tokens: readonly Token[]): Token[][] {
  const right = alignAt(tokens, 2);
  const left = alignAt(tokens.filter((token) => !right.some((group) => group.includes(token))), 0);
  return [...right, ...left].map((group) => group.sort((a, b) => a.piece.box[1] - b.piece.box[1]));
}

/** Heights of the printed lines beside a strip, or null when text also stands in the strip itself. */
function linesBeside(strip: readonly Token[], pieces: readonly Piece[], left: number, right: number) {
  const own = new Set(strip.map(({ piece }) => piece));
  const [top, bottom] = [strip[0]!.piece.box[1], strip.at(-1)!.piece.box[3]];
  const heights: number[] = [];
  for (const piece of [...pieces].sort((a, b) => middleOf(a.box) - middleOf(b.box))) {
    const height = middleOf(piece.box);
    if (own.has(piece) || !piece.text.trim() || height < top || height > bottom) continue;
    if (piece.box[2] > left - piece.size * 0.3 && piece.box[0] < right + piece.size * 0.3) return null;
    // Numbers at the other edge do not make a line.
    if (numberOf.test(piece.text.trim())) continue;
    if (heights.length === 0 || height - heights.at(-1)! > piece.size * 0.6) heights.push(height);
  }
  return heights;
}

function findStrips({ pieces }: PageText, page: number): Strip[] {
  return alignTokens(readTokens(pieces)).flatMap((tokens) => {
    const [left, right] = [Math.min(...tokens.map(({ piece }) => piece.box[0])), Math.max(...tokens.map(({ piece }) => piece.box[2]))];
    const heights = linesBeside(tokens, pieces, left, right);
    // A number that stands level with no line does not count one.
    const isLevel = ({ piece }: Token) => pieces.some((other) => other !== piece && !numberOf.test(other.text.trim()) && other.text.trim() !== '' && levelWith(piece, other));
    if (!heights || !tokens.every(isLevel) || tokens.some(({ value }, index) => index > 0 && value <= tokens[index - 1]!.value)) return [];
    const lines = tokens.slice(1).map((token, index) =>
      heights.filter((height) => height > middleOf(tokens[index]!.piece.box) + token.piece.size * 0.5 && height < middleOf(token.piece.box) + token.piece.size * 0.5).length);
    return [{ page, prefix: tokens[0]!.prefix, tokens, left, right, lines }];
  });
}

/** Whether so many printed lines are as many as the numbers say. Names of speakers and stage directions are not counted. */
const fits = (lines: number, step: number, spare = 0) => lines >= step * 0.8 && lines <= step * 2.5 + 1 + spare;

const countsLines = ({ tokens, lines }: Strip) =>
  lines.filter((count, index) => fits(count, tokens[index + 1]!.value - tokens[index]!.value)).length >= lines.length * 0.8;

const commonStep = ({ tokens }: Strip) => {
  const steps = tokens.slice(1).map(({ value }, index) => value - tokens[index]!.value);
  const step = Math.min(...steps);
  return steps.filter((own) => own % step === 0).length === steps.length ? step : 0;
};

/** The steps of an algorithm are numbered too, but their numbers are part of it, and it takes only a part of the page. */
const isWholePage = ({ tokens }: Strip, { pieces }: PageText) => {
  const [top, bottom] = [tokens[0]!.piece.box[1], tokens.at(-1)!.piece.box[3]];
  const written = pieces.filter(({ text }) => text.trim());
  return written.filter(({ box }) => middleOf(box) > top && middleOf(box) < bottom).length >= written.length * 0.7;
};

/** Whether the lines above and below leave the place of a number free. Otherwise it begins or ends a line of the text. */
function isInMargin({ piece }: Token, pieces: readonly Piece[]) {
  return !pieces.some((other) => other !== piece && other.text.trim() && !numberOf.test(other.text.trim()) &&
    Math.abs(middleOf(other.box) - middleOf(piece.box)) < Math.max(other.size, piece.size) * 3 &&
    other.box[2] > piece.box[0] - piece.size * 0.3 && other.box[0] < piece.box[2] + piece.size * 0.3);
}

/** The type size of most letters. */
function usualSize(pages: readonly PageText[]) {
  const letters = new Map<number, number>();
  for (const { text, size } of pages.flatMap(({ pieces }) => pieces)) letters.set(Math.round(size * 2) / 2, (letters.get(Math.round(size * 2) / 2) ?? 0) + text.trim().length);
  return [...letters].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 0;
}

/**
 * Whether the number can count a paragraph. The number of a footnote stands beside smaller type,
 * and once more in the sentence that the note belongs to. It says which note is meant, so it stays.
 */
function countsParagraph({ piece, value }: Token, pieces: readonly Piece[], usual: number) {
  const isBesideText = pieces.some((other) => levelWith(other, piece) && /\p{L}{3}/u.test(other.text) && piece.size < other.size * 0.75 && other.size > usual * 0.93);
  return isBesideText && !pieces.some((other) => other !== piece && other.size < usual * 0.75 && other.text.trim() === String(value));
}

/** Numbers in small type beside the text that go on from page to page, one for each paragraph. */
function countParagraphs(strips: readonly Strip[], pages: readonly PageText[], usual: number): Strip[] {
  const small = strips.filter(({ page, prefix, tokens }) => !prefix && tokens.every((token, index) =>
    (index === 0 || token.value === tokens[index - 1]!.value + 1) && countsParagraph(token, pages[page]!.pieces, usual)));
  const goesOn = (strip: Strip) => small.some(({ page, tokens }) => page === strip.page + 1 && tokens[0]!.value === strip.tokens.at(-1)!.value + 1);
  return small.filter(goesOn);
}
/** Fewer pages that go on with the numbers of the page before could be chance. */
const pagesInTurn = 2;

/**
 * Numbers of paragraphs behind the text. Before it, such a number reads as the start of its paragraph
 * and may as well be the number of an endnote, so it stays there.
 */
function findParagraphNumbers(strips: readonly Strip[], pages: readonly PageText[]): Piece[] {
  const usual = usualSize(pages);
  const counting = countParagraphs(strips, pages, usual).filter(({ page, tokens }) => tokens.every(({ piece }) =>
    !pages[page]!.pieces.some((other) => other !== piece && levelWith(other, piece) && other.box[0] > piece.box[2])));
  if (counting.length < pagesInTurn) return [];
  const places = counting.map((strip) => placeOf(strip, 1, pages[strip.page]!));
  const found = pages.flatMap((page) => readTokens(page.pieces).filter((token) =>
    places.some((place) => isAt(token, place, page)) && countsParagraph(token, page.pieces, usual) && isInMargin(token, page.pieces)));
  // A small number elsewhere with one of these values is the mark of a note, so they all are numbers of notes.
  const own = new Set(found.map(({ piece }) => piece));
  const values = new Set(found.map(({ value }) => value));
  const isMark = (piece: Piece) => piece.size < usual * 0.75 && !own.has(piece) && /^\d{1,3}$/.test(piece.text.trim()) && values.has(Number(piece.text));
  return pages.some(({ pieces }) => pieces.some(isMark)) ? [] : [...own];
}

const placeOf = ({ prefix, left, right }: Strip, step: number, { frame }: PageText): Place => ({ prefix, step, left: left / frame.width, right: right / frame.width });

const isAt = ({ prefix, value, piece }: Token, place: Place, { frame }: PageText) => prefix === place.prefix && value % place.step === 0 &&
  (Math.abs(place.left - piece.box[0] / frame.width) < 0.01 || Math.abs(place.right - piece.box[2] / frame.width) < 0.01);

/** The printed lines of the whole document, one after the other. */
function readLines(pages: readonly PageText[]): Line[] {
  return pages.flatMap(({ pieces }, page) => {
    const rows: Piece[][] = [];
    for (const piece of pieces.filter(({ text }) => text.trim() && !numberOf.test(text.trim())).sort((a, b) => middleOf(a.box) - middleOf(b.box))) {
      const row = rows.at(-1);
      if (row && middleOf(piece.box) - middleOf(row[0]!.box) <= piece.size * 0.6) row.push(piece);
      else rows.push([piece]);
    }
    const heights = rows.map((row) => middleOf(row[0]!.box));
    const pitch = median(heights.slice(1).map((height, index) => height - heights[index]!));
    return rows.map((row, index): Line => {
      const size = Math.max(...row.map((piece) => piece.size));
      const before = rows[index - 1];
      return {
        page, height: heights[index]!, size, right: Math.max(...row.map(({ box }) => box[2])),
        text: row.sort((a, b) => a.box[0] - b.box[0]).map(({ text }) => text.trim()).join(' '),
        opens: !before || heights[index]! - heights[index - 1]! > pitch * 1.25 || Math.abs(size - Math.max(...before.map((piece) => piece.size))) > size * 0.1,
      };
    });
  });
}

/** The numbers at a place, in the order in which they are read. */
function readMarks(place: Place, pages: readonly PageText[], lines: readonly Line[]): Mark[] {
  return pages.flatMap((own, page) => {
    const tokens = readTokens(own.pieces).filter((token) => isAt(token, place, own) && isInMargin(token, own.pieces));
    if (tokens.length === 0) return [];
    const from = lines.findIndex((line) => line.page === page);
    const onPage = lines.filter((line) => line.page === page);
    return tokens.sort((a, b) => a.piece.box[1] - b.piece.box[1]).flatMap((token) => {
      const at = onPage.findIndex(({ height, size }) => Math.abs(height - middleOf(token.piece.box)) < Math.max(size, token.piece.size) * 0.5);
      return at < 0 ? [] : [{ ...token, page, line: from + at }];
    });
  });
}

/** Lines at the top and bottom of a page, such as titles and notes, stand between the numbers of two pages. */
const linesAroundPage = 5;

/** Numbers of which each stands as many lines below the one before as it says. */
function findChains(marks: readonly Mark[]): Mark[][] {
  const chains: Mark[][] = [];
  for (const mark of marks) {
    const before = chains.at(-1)?.at(-1);
    const step = before ? mark.value - before.value : 0;
    if (before && step > 0 && fits(mark.line - before.line, step, (mark.page - before.page) * linesAroundPage)) chains.at(-1)!.push(mark);
    else chains.push([mark]);
  }
  return chains;
}

/** Whether the first number stands about as many lines below the start of a text as it says. A year never does. */
function beginsCount([first]: readonly Mark[], step: number, lines: readonly Line[]) {
  const { value, line } = first!;
  if (value > step * 2) return false;
  for (let start = line; start >= 0 && line - start < value * 2.5 + 1; start -= 1) {
    if (lines[start]!.opens && fits(line - start + 1, value)) return true;
  }
  return false;
}

/** Speeches of one line end a sentence at most numbers. In a real play it was still one number in eight. */
const leastInSentence = 0.08;

/**
 * How many of the numbers stand inside a sentence. What names an entry, such as a year or a verse, never does.
 * An entry can begin with a small letter, so the line before has to be open as well.
 */
const inSentence = (marks: readonly Mark[], lines: readonly Line[]) => marks.filter(({ line }) => {
  const before = lines[line - 1]?.text ?? '';
  return /[,\u2010\u00AD-]$/u.test(before) || (/^\p{Ll}/u.test(lines[line]!.text) && !endsSentence(before));
}).length;

/** Entries of a chronicle can happen to have as many lines as there are years between them. */
const couldBeYears = (chain: readonly Mark[]) => chain.every(({ value }) => value >= 1000 && value <= 2100);

/** A part of a book can begin with a high number. Its numbers prove themselves by many exact counts in a row. */
function countsForLong(chain: readonly Mark[]) {
  const exact = chain.slice(1).filter((mark, index) => {
    const before = chain[index]!;
    const step = mark.value - before.value;
    return mark.line - before.line >= step && mark.line - before.line <= step * 1.5 + (mark.page - before.page) * linesAroundPage;
  });
  return chain.length >= 6 && new Set(chain.map(({ page }) => page)).size > 1 && exact.length >= (chain.length - 1) * 0.8;
}

/** Whether every line has its number and the lines fill the page, which the items of a list and the verses of a chapter do not. */
function countsEachLine(chain: readonly Mark[], lines: readonly Line[]) {
  const single = chain.slice(1).filter((mark, index) => mark.page !== chain[index]!.page || mark.line - chain[index]!.line === mark.value - chain[index]!.value);
  const edge = Math.max(...chain.map(({ line }) => lines[line]!.right));
  const full = chain.filter(({ line, piece }) => lines[line]!.right > edge * 0.8 + piece.box[2] * 0.2);
  return single.length >= (chain.length - 1) * 0.7 && (chain[0]!.prefix !== '' || full.length >= chain.length * 0.6);
}

/** The numbers at one place that surely count lines. All others stay in the text. */
function findCounting(place: Place, pages: readonly PageText[], lines: readonly Line[]): Mark[] {
  const chains = findChains(readMarks(place, pages, lines));
  const isProven = (chain: readonly Mark[]) => beginsCount(chain, place.step, lines) || (countsForLong(chain) && !couldBeYears(chain) && inSentence(chain, lines) > 1);
  const isRight = (chain: readonly Mark[]) => place.step > 1 || countsEachLine(chain, lines);
  const proven = chains.filter((chain) => chain.length >= 3 && isProven(chain) && isRight(chain));
  if (proven.length === 0 || inSentence(proven.flat(), lines) < proven.flat().length * leastInSentence) return [];
  // Once the place is known, a page that begins with a higher number needs less proof.
  return chains.filter((chain) => isRight(chain) && (chain.length > 1 || beginsCount(chain, place.step, lines))).flat();
}

/**
 * Numbers in the margin that count the printed lines or the paragraphs, as in editions of plays, long poems and laws.
 * They would stand between the words of the text. A number is left out only when it stands about as
 * many lines below the start of its text, or below the number before it, as it says.
 */
export function findLineNumbers(pages: readonly PageText[]): { lines: Set<Piece>; paragraphs: Set<Piece> } {
  const strips = pages.flatMap(findStrips);
  const places: Place[] = [];
  for (const strip of strips) {
    if (strip.tokens.length < 3 || !countsLines(strip)) continue;
    const [step, page] = [commonStep(strip), pages[strip.page]!];
    const isEachLine = step === 1 && strip.tokens.length >= enoughLines && isWholePage(strip, page);
    if (step < smallestStep && !isEachLine) continue;
    if (!places.some((place) => place.step === step && isAt({ ...strip.tokens[0]!, value: 0 }, place, page))) places.push(placeOf(strip, step, page));
  }
  const lines = places.length > 0 ? readLines(pages) : [];
  return {
    lines: new Set(places.flatMap((place) => findCounting(place, pages, lines)).map(({ piece }) => piece)),
    paragraphs: new Set(findParagraphNumbers(strips, pages)),
  };
}
