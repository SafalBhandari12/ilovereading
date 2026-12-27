import { isTextBlock } from '../document/model';
import type { Block, SourceSpan, TextBlock } from '../document/model';

const escaped = (text: string) => text.replace(/[*†‡§¶]/g, '\\$&');

/** Where the words of a note begin, after its own mark. */
export const noteStart = (text: string, mark: string) => new RegExp(`^${escaped(mark)}[.)]?\\s*`).exec(text)?.[0].length ?? 0;

const opensNote = /^(?:[*†‡§¶]{1,3}|\d{1,3}(?!\d))/;
/** Type of the same size gives lines of nearly the same height. */
const sameSize = 1.15;

/** The space that some lines take on one page. */
function areaOf(spans: readonly SourceSpan[]) {
  const boxes = spans.map(({ bbox }) => bbox);
  const heights = boxes.map(([, top, , bottom]) => bottom - top).sort((a, b) => a - b);
  return {
    left: Math.min(...boxes.map(([left]) => left)), right: Math.max(...boxes.map(([, , right]) => right)),
    top: Math.min(...boxes.map(([, top]) => top)), bottom: Math.max(...boxes.map(([, , , bottom]) => bottom)),
    line: heights[heights.length >> 1]!,
  };
}

/**
 * All paragraphs of a note. The text names only the first. The others stand right below it, in the same
 * column and type, and do not open with a mark of their own. What is not sure to belong to it is left out.
 */
export function noteBlocks(blocks: readonly Block[], noteId: string): TextBlock[] {
  const first = blocks.findIndex(({ id }) => id === noteId);
  const note = blocks[first];
  if (!note || !isTextBlock(note)) return [];
  const found = [note];
  for (const block of blocks.slice(first + 1)) {
    const page = found.at(-1)!.sources.at(-1)?.pageIndex;
    const own = found.at(-1)!.sources.filter(({ pageIndex }) => pageIndex === page);
    if (!isTextBlock(block) || block.type === 'heading' || block.type === 'caption' || opensNote.test(block.text)) break;
    if (own.length === 0 || block.sources[0]?.pageIndex !== page) break;
    const [above, below] = [areaOf(own), areaOf(block.sources.filter(({ pageIndex }) => pageIndex === page))];
    const isBelow = below.top >= above.bottom - above.line / 2 && below.top - above.bottom < above.line * 3;
    const isSameColumn = below.left < above.right && below.right > above.left;
    const ratio = below.line / above.line;
    if (!isBelow || !isSameColumn || ratio > sameSize || ratio < 1 / sameSize) break;
    found.push(block);
  }
  return found;
}
