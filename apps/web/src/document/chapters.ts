import type { PDFDocumentProxy } from 'pdfjs-dist';
import { abortable } from './abortable.ts';
import { areaOf, centerInside } from './geometry.ts';
import { isTextBlock } from './model.ts';
import type { Block, NormBox, ReflowDocument, TextBlock } from './model.ts';
import { hasUnknownCharacters } from './text.ts';

/** One line of the table of contents that a PDF can carry besides its pages. */
export type OutlineEntry = {
  title: string;
  /** 1 for the outermost entries. */
  level: number;
  pageIndex: number;
  /** How far down the page it points, from 0 to 1, when the file says so. */
  top?: number;
};

export type Chapter = {
  /** Stable within a revision and deterministic for identical input. */
  id: string;
  title: string;
  level: number;
  /** The chapter runs from this block to the start of the next one. Several can start at one block. */
  startBlockId: string;
  pageIndex: number;
  /** The file names no chapters, so this one was taken from a heading that was recognized by its type. */
  inferred: boolean;
};

const maxEntries = 2000;
const maxDepth = 6;

type OutlineItem = Awaited<ReturnType<PDFDocumentProxy['getOutline']>>[number];

/** Destinations are [page, kind, ...numbers]. The number that says how high it is depends on the kind. */
function readHeight(destination: readonly unknown[]) {
  const kind = (destination[1] as { name?: unknown } | null | undefined)?.name;
  const y = kind === 'XYZ' ? destination[3] : kind === 'FitH' || kind === 'FitBH' ? destination[2] : undefined;
  return typeof y === 'number' && Number.isFinite(y) ? y : null;
}

async function readPlace(pdf: PDFDocumentProxy, item: OutlineItem): Promise<Pick<OutlineEntry, 'pageIndex' | 'top'> | null> {
  const destination: unknown = typeof item.dest === 'string' ? await pdf.getDestination(item.dest) : item.dest;
  if (!Array.isArray(destination)) return null;
  const target: unknown = destination[0];
  const pageIndex = typeof target === 'number' ? target : await pdf.getPageIndex(target as Parameters<PDFDocumentProxy['getPageIndex']>[0]);
  if (!Number.isInteger(pageIndex) || pageIndex < 0 || pageIndex >= pdf.numPages) return null;
  const y = readHeight(destination);
  if (y === null) return { pageIndex };
  const [, bottom = 0, , top = 1] = (await pdf.getPage(pageIndex + 1)).view;
  return { pageIndex, top: Math.min(1, Math.max(0, (Math.max(top, bottom) - y) / Math.abs(top - bottom))) };
}

/** These could turn the text around a title. The letters of a language written from right to left need none of them. */
const directionMarks = /[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;

/** Reads the table of contents of the file. Empty when it has none or it cannot be read. Plain data that can be stored. */
export async function readOutline(pdf: PDFDocumentProxy, signal: AbortSignal): Promise<OutlineEntry[]> {
  const entries: OutlineEntry[] = [];
  const read = async (items: readonly OutlineItem[], level: number): Promise<void> => {
    for (const item of items) {
      if (entries.length >= maxEntries) return;
      const title = item.title.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ').replace(directionMarks, '').replace(/\s+/g, ' ').trim();
      const place = await abortable(readPlace(pdf, item), signal).catch(() => null);
      signal.throwIfAborted();
      if (place && title) entries.push({ title, level, ...place });
      if (level < maxDepth) await read(item.items as OutlineItem[], level + 1);
    }
  };
  try {
    // PDF.js answers null for a file without one, whatever its types say.
    await read(await abortable(pdf.getOutline(), signal) as OutlineItem[] | null ?? [], 1);
  } catch {
    signal.throwIfAborted();
  }
  return entries;
}

const lettersOf = (text: string) => text.normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const pageOf = (block: Block) => block.sources[0]?.pageIndex ?? 0;

/** Lists of page thumbnails and scanner bookmarks say nothing about the book. */
function isUseful(outline: readonly OutlineEntry[]) {
  const named = outline.filter(({ title }) => /\p{L}{2}/u.test(title.replace(/^(?:page|seite|p\.)\s*[\divxlc]+$/i, '')));
  return named.length >= 2 && named.length >= outline.length * 0.3;
}

/** Whether the block, or the block and the headings right after it, say the title. */
function saysTitle(blocks: readonly Block[], index: number, title: string) {
  let text = '';
  for (let at = index; at < Math.min(blocks.length, index + 3); at += 1) {
    const block = blocks[at]!;
    if (!isTextBlock(block) || block.text.length > 250 || (at > index && (block.type !== 'heading' || blocks[index]!.type !== 'heading'))) break;
    text += lettersOf(block.text);
    if (text === title || (title.length >= 6 && text.endsWith(title) && text.length <= title.length + 12)) return true;
    // Some files leave the number or the second line of a title out.
    if (at === index && block.type === 'heading' && text.length >= 6 && (title.startsWith(text) || title.endsWith(text))) return true;
  }
  return false;
}

function findStart(blocks: readonly Block[], firstOfPage: ReadonlyMap<number, number>, { title, pageIndex, top }: OutlineEntry) {
  const wanted = lettersOf(title);
  let first = -1;
  // A page can leave no block at all. The chapter then starts with what follows.
  for (let index = firstOfPage.get(pageIndex) ?? blocks.findIndex((block) => pageOf(block) > pageIndex); index >= 0 && index < blocks.length; index += 1) {
    const block = blocks[index]!;
    if (pageOf(block) > pageIndex && first >= 0) break;
    if (first < 0) first = index;
    if (wanted && saysTitle(blocks, index, wanted)) return blocks[index]!;
    if (pageOf(block) > pageIndex) break;
  }
  if (first < 0) return null;
  const below = top === undefined ? undefined : blocks.slice(first).find((block) =>
    pageOf(block) > pageIndex || (block.sources[0]?.bbox[1] ?? 0) >= top - 0.03);
  return below ?? blocks[first]!;
}

/** "Chapter 4" or "IV", whose name is the next heading. */
const isBareNumber = (text: string) => /^(?:(?:chapter|part|book|canto|section|appendix|act|kapitel|teil|chapitre|partie|capítulo|parte)\s+[\p{L}\d]{1,12}|[\divxlc]{1,7})[.:]?$/iu.test(text.trim());
const isNumbered = (text: string) => /^(?:\w+\s)?\(?[\dIVX]+(?:[.-]\d+)*[.):]?\s/.test(text);

type Heading = Extract<TextBlock, { type: 'heading' }>;

/** Recognition makes headings of blots and of single words in large type. */
function isTitle({ text, origin }: TextBlock) {
  if (!/[\p{L}\p{N}]/u.test(text) || hasUnknownCharacters(text)) return false;
  return origin !== 'ocr' || /^[IVXLC]+\.?$/.test(text) || (/^["“‘]?[\p{Lu}\d]/u.test(text) && (text.match(/\p{L}/gu)?.length ?? 0) >= 4);
}

/** Bold openings of paragraphs look like titles. Most words of a sentence are small, and it ends as one or the next block goes on with it. */
function isSentence(text: string, next: Block | undefined) {
  const words = text.split(/\s+/);
  if (/^\p{Ll}/u.test(text) && words.length >= 5 && /\.\d{0,3}$/.test(text)) return true;
  if (words.length < 5 || words.filter((word) => /^\p{Ll}/u.test(word)).length < words.length * 0.4) return false;
  if (/^\p{Ll}/u.test(text) || /:$/.test(text)) return true;
  const endsHere = /[.!?]\s?["“”‘’«»)]*\d{0,3}$/.test(text);
  const goesOnBelow = next !== undefined && isTextBlock(next) && /^[(\p{Ll}]/u.test(next.text);
  return words.length >= 10 && (endsHere || goesOnBelow);
}

/** A page number next to capitals at the top of a scan. Its chapter began on an earlier page. */
const isRunningHead = ({ text, origin, sources }: TextBlock) => origin === 'ocr' && (sources[0]?.bbox[3] ?? 1) < 0.15 && !isBareNumber(text) &&
  !/\p{Ll}/u.test(text) && /^\d{1,3}\s+\p{L}|\p{L}[!?]?\s+\d{1,3}$/u.test(text);

/** Finds the words in a picture and next to it that name its parts. Unlike a title in the next column, those have no text below them. */
function makeLabelFinder(blocks: readonly Block[]) {
  const pictures = new Map<number, NormBox[]>();
  for (const block of blocks) {
    if (block.type !== 'region' || block.kind !== 'figure') continue;
    for (const { pageIndex, bbox } of block.sources) if (areaOf(bbox) < 0.6) pictures.set(pageIndex, [...pictures.get(pageIndex) ?? [], bbox]);
  }
  return (heading: Heading, next: Block | undefined) => {
    const { bbox, pageIndex } = heading.sources[0]!;
    const middle = (bbox[1] + bbox[3]) / 2;
    const hasText = next !== undefined && pageOf(next) === pageIndex && isTextBlock(next) && next.type !== 'heading' && /\p{Ll}/u.test(next.text);
    return (pictures.get(pageIndex) ?? []).some((picture) => centerInside(bbox, picture) || (!hasText && !/\p{Ll}/u.test(heading.text) &&
      picture[1] < middle && middle < picture[3] && Math.max(picture[0] - bbox[2], bbox[0] - picture[2]) < 0.2));
  };
}

/** Whether a heading opens a part of the book, and not a table, a picture or a paragraph. */
function opensChapter(block: Heading, before: Block | undefined, next: Block | undefined) {
  const { text } = block;
  if (/^[•‣▪◦●■]/.test(text) || /(?:\.\s?){4,}/.test(text) || /\.\s\.\s\d+$/.test(text)) return false;
  // The name of a table stands below its number, and again on each page that it goes on to.
  if (before?.type === 'caption' && before.text.length < 16) return false;
  return !isSentence(text, next) && !isRunningHead(block);
}

/** The second line of a title that was too long for one. */
function goesOn(above: TextBlock, below: TextBlock) {
  const [a, b] = [above.sources.at(-1)!, below.sources[0]!];
  const isNear = a.pageIndex === b.pageIndex && b.bbox[1] >= a.bbox[1] && b.bbox[1] - a.bbox[3] < b.bbox[3] - b.bbox[1];
  return isNear && (/^\p{Ll}/u.test(below.text) || (isNumbered(above.text) && !isNumbered(below.text)));
}

/** Without a number that is only shown as a picture, "Chapter : The Ferry" is "The Ferry". */
const titleOf = ({ text, inlineRegions }: TextBlock) =>
  (inlineRegions?.length ? text.replace(/^\p{L}+\s*[:.]\s*/u, '') : text).replace(/\s+/g, ' ').trim();

function fromHeadings(blocks: readonly Block[]): Chapter[] {
  const chapters: Chapter[] = [];
  const isLabel = makeLabelFinder(blocks);
  let above: Heading | undefined;
  for (const [index, block] of blocks.entries()) {
    const isNamed = above !== undefined && isBareNumber(above.text);
    if (block.type !== 'heading' || !isTitle(block) || !titleOf(block) || isLabel(block, blocks[index + 1]) || (!isNamed && !opensChapter(block, blocks[index - 1], blocks[index + 1]))) {
      above = undefined;
      continue;
    }
    const last = chapters.at(-1);
    const isName = isNamed && !isBareNumber(block.text);
    if (last && above && (isName || (above.level === block.level && goesOn(above, block)))) {
      last.title = isName ? `${last.title.replace(/[.:]$/, '')}. ${titleOf(block)}` : `${last.title} ${titleOf(block)}`;
      last.level = Math.min(last.level, block.level);
    } else {
      chapters.push({ id: `c-${block.id}`, title: titleOf(block), level: block.level, startBlockId: block.id, pageIndex: pageOf(block), inferred: true });
    }
    above = block;
  }
  return chapters;
}

/**
 * The chapters of a book in reading order, from the table of contents in the file or else from its
 * headings. Text before the first one belongs to none. Empty when the book shows no headings.
 */
export function findChapters({ blocks }: Pick<ReflowDocument, 'blocks'>, outline: readonly OutlineEntry[] = []): Chapter[] {
  if (!isUseful(outline)) return fromHeadings(blocks);
  const firstOfPage = new Map<number, number>();
  for (const [index, block] of blocks.entries()) if (!firstOfPage.has(pageOf(block))) firstOfPage.set(pageOf(block), index);
  const outermost = Math.min(...outline.map(({ level }) => level));
  const places = new Map(blocks.map(({ id }, index) => [id, index]));
  return outline.flatMap((entry, index): Chapter[] => {
    const start = findStart(blocks, firstOfPage, entry);
    return start ? [{ id: `o${index + 1}-${start.id}`, title: entry.title, level: entry.level - outermost + 1, startBlockId: start.id, pageIndex: pageOf(start), inferred: false }] : [];
  }).sort((a, b) => places.get(a.startBlockId)! - places.get(b.startBlockId)!);
}
