import type { TextBlock } from './model.ts';

/** Stands in copied text for a picture whose words nobody knows: the object replacement character. */
export const unknownPicture = '\uFFFC';

/**
 * The text of a block with its small pictures as words, for copying and for reading aloud. The offsets
 * are those of the block's own text. No picture is left out silently: an unknown one leaves a mark.
 */
export function textWithPictures(block: Pick<TextBlock, 'text' | 'inlineRegions'>, start = 0, end = block.text.length): string {
  const { text, inlineRegions = [] } = block;
  let copied = '';
  let done = start;
  for (const { at, extractedText } of [...inlineRegions].sort((a, b) => a.at - b.at)) {
    const isInside = at >= start && (at < end || (at === end && end === text.length));
    if (!isInside) continue;
    copied += text.slice(done, at) + (extractedText?.trim() || unknownPicture);
    done = at;
    // The space in front of a picture is in the text, and the one behind it is not.
    if (/\s$/.test(text.slice(0, at)) && /^[\p{L}\p{N}]/u.test(text.slice(at))) copied += ' ';
  }
  return copied + text.slice(done, end);
}
