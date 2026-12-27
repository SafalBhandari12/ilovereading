import { isTextBlock } from '../document/model';
import type { Block, Locator, NormBox, ReflowDocument, TextBlock, TextRange } from '../document/model';
import { createLocator, quoteText, resolveLocator } from '../reflow/locator';
import { isSamePassage } from '../storage/corrections';
import type { Correction } from '../storage/library-records';
import { cleanWording, correctBlock } from './correct-block';

export type Corrected = {
  document: ReflowDocument;
  /** Their words are not in this version of the text, or stand at another place. Nothing was guessed. */
  unplaced: Correction[];
  /** The corrections that are in the text, by the id of their block. */
  placed: Map<string, Correction[]>;
};

const oneSpace = (text: string) => text.replace(/\s+/g, ' ').trim();

/** While a book is read for the first time, its text grows page by page. What comes later is not lost, only not there yet. */
export function isStillToCome({ coverage }: ReflowDocument, { locator }: Pick<Correction, 'locator'>) {
  const pages = new Set(coverage.map(({ pageIndex }) => pageIndex));
  return pages.size > 0 && locator.source.some(({ pageIndex }) => !pages.has(pageIndex));
}

/** Only the same words at the same place of the original page, inside one block. */
function placeOf(document: ReflowDocument, { locator }: Pick<Correction, 'locator'>): TextRange | null {
  const resolution = resolveLocator(document, locator);
  if (resolution.status === 'unresolved' || resolution.ranges.length !== 1) return null;
  // The search of places forgives other hyphens and spaces. A correction must not.
  return oneSpace(quoteText(document, resolution.ranges)) === oneSpace(locator.quote.exact) ? resolution.ranges[0]! : null;
}

/**
 * Puts the reader's wordings into the text. `document` is the text as it was extracted, and it does not
 * change. Pass that one and never a corrected one, because the places are looked up in the extracted words.
 */
export function applyCorrections(document: ReflowDocument, corrections: readonly Correction[]): Corrected {
  const unplaced: Correction[] = [];
  const places = new Map<string, { range: TextRange; correction: Correction }[]>();
  // Of two wordings for one passage the newer one is shown.
  for (const correction of [...corrections].sort((a, b) => b.updatedAt - a.updatedAt)) {
    const range = placeOf(document, correction);
    const others = range ? places.get(range.blockId) ?? [] : [];
    if (!range || others.some((other) => other.range.start < range.end && other.range.end > range.start)) {
      if (range || !isStillToCome(document, correction)) unplaced.push(correction);
    }
    else places.set(range.blockId, [...others, { range, correction }]);
  }
  const placed = new Map([...places].map(([id, found]) => [id, found.map(({ correction }) => correction)]));
  if (places.size === 0) return { document, unplaced, placed };

  const blocks = document.blocks.map((block): Block => {
    const found = places.get(block.id);
    if (!found || !isTextBlock(block)) return block;
    // From the end to the start, so that the earlier offsets stay right.
    return found.sort((a, b) => b.range.start - a.range.start).reduce<TextBlock>((changed, { range, correction }) => {
      const wording = cleanWording(correction.text, block.lines !== undefined);
      if (!wording || wording === changed.text.slice(range.start, range.end)) return changed;
      const inside = changed === block ? document : { ...document, blocks: [changed] };
      return correctBlock(inside, changed, range, wording);
    }, block);
  });
  return { document: { ...document, blocks }, unplaced, placed };
}

/** Where a new correction belongs: the whole passage in the text as it was extracted. */
export function passageLocator(extracted: ReflowDocument, blockId: string): Locator | null {
  const block = extracted.blocks.find(({ id }) => id === blockId);
  return block && isTextBlock(block) ? createLocator(extracted, [{ blockId, start: 0, end: block.text.length }]) : null;
}

/** The passage that a wording was begun for: the same words, alone in their block or with a correction already. */
export function passageOf(extracted: ReflowDocument, placed: ReadonlyMap<string, readonly Correction[]>, locator: Locator): string | null {
  const range = placeOf(extracted, { locator });
  if (!range) return null;
  const block = extracted.blocks.find(({ id }) => id === range.blockId);
  const isWhole = block !== undefined && isTextBlock(block) && range.start === 0 && range.end === block.text.length;
  const corrected = placed.get(range.blockId)?.[0];
  return (corrected ? isSamePassage(corrected.locator, locator) : isWhole) ? range.blockId : null;
}

const area = ([left, top, right, bottom]: NormBox) => Math.max(0, right - left) * Math.max(0, bottom - top);
const overlap = (a: NormBox, b: NormBox) => area([Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.min(a[2], b[2]), Math.min(a[3], b[3])]);

/** The passage that now stands where an unplaced correction was made. Only a suggestion for the reader to decide on. */
export function passageInstead(document: ReflowDocument, { locator }: Correction): TextBlock | null {
  const total = locator.source.reduce((sum, { boxes }) => boxes.reduce((inner, box) => inner + area(box), sum), 0);
  let best: { block: TextBlock; shared: number } | null = null;
  for (const block of document.blocks) {
    if (!isTextBlock(block)) continue;
    const shared = locator.source.reduce((sum, { pageIndex, boxes }) => (
      sum + block.sources.filter((span) => span.pageIndex === pageIndex)
        .reduce((inner, { bbox }) => inner + boxes.reduce((most, box) => most + overlap(box, bbox), 0), 0)
    ), 0);
    if (shared > (best?.shared ?? 0)) best = { block, shared };
  }
  return best && best.shared >= total / 2 ? best.block : null;
}
