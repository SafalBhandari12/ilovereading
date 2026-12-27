import type { NormBox } from '../document/model';

/** Which way text runs on the unrotated page, in degrees clockwise. Only quarter turns are told apart. */
export type Direction = 0 | 90 | 180 | 270;

/** One piece of selectable text: a node of the page and what it covers on the page. */
export type TextPiece = {
  node: Text;
  text: string;
  /** Where it begins in the text of the page. */
  start: number;
  direction: Direction;
  /** The place of the characters from `from` to `to` of this piece. */
  boxBetween: (from: number, to: number) => NormBox;
};

/** The selectable text of one page. */
export type PageText = {
  pageIndex: number;
  /** `file` is text that the PDF itself holds, `stored` includes words that were recognized. */
  origin: 'file' | 'stored';
  /** Points of the unrotated page. */
  width: number;
  height: number;
  /** All pieces in their order, with a line break where a line ends. */
  text: string;
  pieces: TextPiece[];
  /** Learns where each letter is drawn, so that the boxes of a part of a line are exact. */
  makeExact: () => Promise<void>;
  /**
   * Moves every word over its picture, where the font of the file spaces its letters otherwise than
   * the one that stands in for it. Replaces the nodes, so nothing may be selected on the page.
   */
  refit: () => void;
};

export type PageSelection = { page: PageText; from: number; to: number };

/** What a range of the document covers on this page. Null when it does not reach its text. */
export function selectionOn(page: PageText, range: Range): PageSelection | null {
  let from: number | null = null;
  let to = 0;
  for (const { node, text, start } of page.pieces) {
    if (!range.intersectsNode(node)) continue;
    const first = node === range.startContainer ? range.startOffset : 0;
    const last = node === range.endContainer ? range.endOffset : text.length;
    if (first >= last) continue;
    from ??= start + first;
    to = start + last;
  }
  if (from === null || !page.text.slice(from, to).trim()) return null;
  return { page, from, to };
}

/** A part of a page's text as one passage. A word that the line cut in two stays marked by its hyphen. */
export function joinLines(text: string) {
  return text
    .replace(/(\p{L}[-\u2010\u00AD])\s*\n\s*(?=\p{L})/gu, '$1')
    .replace(/\s+/g, ' ');
}

const area = ([xMin, yMin, xMax, yMax]: NormBox) => (xMax - xMin) * (yMax - yMin);

/** Joins the boxes of words that stand in one line. */
function joinBoxes(boxes: readonly { box: NormBox; direction: Direction }[], width: number, height: number): NormBox[] {
  const joined: { box: NormBox; direction: Direction }[] = [];
  for (const { box, direction } of boxes) {
    const last = joined.at(-1);
    const [along, across] = direction % 180 === 0 ? [0, 1] : [1, 0];
    const [lengthways, sideways] = direction % 180 === 0 ? [width, height] : [height, width];
    if (last?.direction === direction) {
      const a = last.box;
      const thickness = Math.min(a[across + 2]! - a[across]!, box[across + 2]! - box[across]!);
      const shared = Math.min(a[across + 2]!, box[across + 2]!) - Math.max(a[across]!, box[across]!);
      const gap = Math.max(a[along]!, box[along]!) - Math.min(a[along + 2]!, box[along + 2]!);
      if (shared >= thickness * 0.6 && gap * lengthways <= thickness * sideways * 1.5) {
        last.box = [Math.min(a[0], box[0]), Math.min(a[1], box[1]), Math.max(a[2], box[2]), Math.max(a[3], box[3])];
        continue;
      }
    }
    joined.push({ box, direction });
  }
  return joined.map(({ box }) => box).filter((box) => area(box) > 0);
}

/** The selected words as boxes on the unrotated page, one for each line. */
export function boxesOf({ page, from, to }: PageSelection): NormBox[] {
  const boxes = page.pieces.flatMap(({ start, text, direction, boxBetween }) => {
    let first = Math.max(0, from - start);
    let last = Math.min(text.length, to - start);
    while (first < last && /\s/.test(text.charAt(first))) first += 1;
    while (last > first && /\s/.test(text.charAt(last - 1))) last -= 1;
    return first < last ? [{ box: boxBetween(first, last), direction }] : [];
  });
  return joinBoxes(boxes, page.width, page.height);
}

/** Only letters count, because the book joins lines and words that a line break cut in two. */
const letters = (text: string) => text.replace(/[\s\u2010\u00AD-]+/g, '');
const rightToLeft = /[\u0590-\u08FF\uFB1D-\uFDFF\uFE70-\uFEFF]/;
/** How many places at each end are tried, nearest first. */
const triedEdges = 6;
const comparedLetters = 8;

/**
 * The book only knows the place of whole lines and shares a line out by its number of letters, which
 * is off by a few of them. Finds the words of `quote` that such a box means and gives their real
 * place. The box stays as it is when they are not there.
 */
export function fitToWords(page: PageText, box: NormBox, quote: string): NormBox {
  const wanted = letters(quote);
  if (!wanted || rightToLeft.test(wanted)) return box;
  const [opening, ending] = [wanted.slice(0, comparedLetters), wanted.slice(-comparedLetters)];
  const starts: { at: number; distance: number }[] = [];
  const ends: { at: number; distance: number }[] = [];
  for (const { text, start, direction, boxBetween } of page.pieces) {
    if (!text.trim()) continue;
    const [along, across, length, height] = direction % 180 === 0 ? [0, 1, page.width, page.height] : [1, 0, page.height, page.width];
    const line = boxBetween(0, text.length);
    const shared = Math.min(line[across + 2]!, box[across + 2]!) - Math.max(line[across]!, box[across]!);
    if (shared < Math.min(line[across + 2]! - line[across]!, box[across + 2]! - box[across]!) / 2) continue;
    const reach = (line[across + 2]! - line[across]!) * height * 2;
    // Turned halfway round or to the left, a line begins at its greater edge.
    const [first, last] = direction < 180 ? [along, along + 2] : [along + 2, along];
    for (const { index, 0: word } of text.matchAll(/\S+/g)) {
      for (let offset = index; offset < index + word.length; offset += 1) {
        const isStart = offset === index || letters(page.text.slice(start + offset, start + offset + 40)).startsWith(opening);
        const isEnd = offset === index + word.length - 1 || letters(page.text.slice(Math.max(0, start + offset - 40), start + offset + 1)).endsWith(ending);
        if (!isStart && !isEnd) continue;
        const letter = boxBetween(offset, offset + 1);
        const [toStart, toEnd] = [Math.abs(letter[first]! - box[first]!) * length, Math.abs(letter[last]! - box[last]!) * length];
        if (isStart && toStart <= reach) starts.push({ at: start + offset, distance: toStart });
        if (isEnd && toEnd <= reach) ends.push({ at: start + offset + 1, distance: toEnd });
      }
    }
  }
  const nearest = (edges: typeof starts) => edges.sort((a, b) => a.distance - b.distance).slice(0, triedEdges);
  const pairs = nearest(starts).flatMap((from) => nearest(ends).map((to) => ({ from: from.at, to: to.at, distance: from.distance + to.distance })));
  const found = pairs.sort((a, b) => a.distance - b.distance)
    .find(({ from, to }) => from < to && wanted.includes(letters(page.text.slice(from, to))));
  const boxes = found ? boxesOf({ page, from: found.from, to: found.to }) : [];
  return boxes.length === 1 ? boxes[0]! : box;
}
