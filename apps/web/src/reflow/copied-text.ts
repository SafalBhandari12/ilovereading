import { textWithPictures } from '../document/copy-text';
import { isTextBlock } from '../document/model';
import type { ReflowDocument, TextRange } from '../document/model';

/**
 * What goes to the clipboard: paragraphs with an empty line between them, verse line by line, and the words
 * of small pictures at their places. Locators quote the plain text instead, see quoteText().
 */
export function copiedText({ blocks }: Pick<ReflowDocument, 'blocks'>, ranges: readonly TextRange[]): string {
  const wanted = new Set(ranges.map(({ blockId }) => blockId));
  const byId = new Map(blocks.filter(({ id }) => wanted.has(id)).map((block) => [block.id, block]));
  let copied = '';
  let last = '';
  for (const { blockId, start, end } of ranges) {
    const block = byId.get(blockId);
    if (!block || !isTextBlock(block)) continue;
    // The end of a printed page parts neither a stanza nor a paragraph.
    if (copied) copied += last === blockId ? ' ' : block.continuesLines ? '\n' : '\n\n';
    copied += textWithPictures(block, start, end);
    last = blockId;
  }
  return copied;
}
