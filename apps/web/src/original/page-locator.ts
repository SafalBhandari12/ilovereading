import type { Locator, ReflowDocument } from '../document/model';
import { createLocator, resolveLocator } from '../reflow/locator';
import { boxesOf, joinLines } from './page-text';
import type { PageSelection } from './page-text';

/** As long as in the locators of the book. */
const contextLength = 32;
/** Enough to still have that much after line breaks and spaces were joined. */
const readLength = 120;

/**
 * A place in the file from words that were selected on its pages. The page, the boxes and the
 * words are what counts. Block ids of the book are added by `placeInBook`.
 */
export function locatorOf(selections: readonly PageSelection[]): Locator | null {
  const [first, last] = [selections[0], selections.at(-1)];
  if (!first || !last) return null;
  const whole = selections.map(({ page, from, to }) => page.text.slice(from, to)).join('\n');
  const exact = joinLines(whole).trim();
  if (!exact) return null;
  // Read together with the edge of the quote, because a line break after a hyphen depends on both sides.
  const [begin, end] = [exact.slice(0, 1), exact.slice(-2)];
  const before = first.page.text.slice(Math.max(0, first.from - readLength), first.from) + (/^\s*/.exec(whole)?.[0] ?? '');
  const after = (/\s*$/.exec(whole)?.[0] ?? '') + last.page.text.slice(last.to, last.to + readLength);
  return {
    revisionId: '',
    ranges: [],
    quote: {
      exact,
      prefix: joinLines(before + begin).slice(0, -1).slice(-contextLength),
      suffix: joinLines(end + after).slice(end.length).slice(0, contextLength),
    },
    source: selections.map((selection) => ({ pageIndex: selection.page.pageIndex, boxes: boxesOf(selection) }))
      .filter(({ boxes }) => boxes.length > 0),
  };
}

const lineHyphen = '[-\\u2010\\u00AD]';
const atEnd = new RegExp(`${lineHyphen}$`);
const atStart = new RegExp(`^${lineHyphen}`);

/** A word that a line break cut in two is one word in the book. Half of it then has letters next to it, not a hyphen. */
function spellings(locator: Locator): Locator[] {
  const { exact, prefix, suffix } = locator.quote;
  const joined = {
    exact: exact.replace(atEnd, '') || exact,
    prefix: prefix.replace(atEnd, ''),
    suffix: suffix.replace(atStart, ''),
  };
  return [
    locator,
    ...([{ prefix: joined.prefix }, { suffix: joined.suffix }, { exact: joined.exact }, joined])
      .map((change) => ({ ...locator, quote: { ...locator.quote, ...change } })),
  ];
}

/**
 * Finds the same words in the book and takes over its wording, its context and its block ids. The
 * boxes stay as they were measured on the page. Words that the book does not have in this order
 * keep their place on the page only.
 */
export function placeInBook(document: ReflowDocument, locator: Locator): Locator {
  for (const spelling of spellings(locator)) {
    const resolution = resolveLocator(document, spelling);
    if (resolution.status === 'unresolved') continue;
    const inBook = createLocator(document, resolution.ranges);
    if (inBook) return { ...inBook, source: locator.source };
  }
  return locator;
}
