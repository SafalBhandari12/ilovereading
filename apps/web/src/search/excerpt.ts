import type { Query } from './query.ts';
import { markedParts } from './word-index.ts';
import type { Match } from './word-index.ts';
import { wordsOf } from './words.ts';

/** A match with some of the text around it. The parts put together are what to show. */
export type Excerpt = {
  /** UTF-16 offsets in the text of the passage. */
  start: number;
  end: number;
  parts: { text: string; isMatch: boolean }[];
};

const before = 60;
const length = 180;

/** Cuts between words, unless a word is longer than the room there is. */
function cutAround(text: string, start: number) {
  let from = Math.max(0, start - before);
  if (from > 0) {
    const space = text.slice(from, start).search(/\s/);
    from = space >= 0 ? from + space + 1 : from;
    if (/[\udc00-\udfff]/.test(text.charAt(from))) from += 1;
  }
  let to = Math.min(text.length, from + length);
  if (to < text.length) {
    const space = text.slice(start, to).search(/\s\S*$/);
    if (space > 0) to = start + space;
    else if (/[\udc00-\udfff]/.test(text.charAt(to))) to += 1;
  }
  return { from, to };
}

/** The matches of one passage. Several at once are cheaper, because the passage is read only once. */
export function excerptsOf(passage: string, query: Query, matches: readonly Match[]): Excerpt[] {
  const words = wordsOf(passage);
  const marks = markedParts(passage, query);
  return matches.flatMap(({ first, last }) => {
    const start = words[first]?.start;
    const end = words[last]?.end;
    // The passage was replaced while the book was searched.
    if (start === undefined || end === undefined) return [];
    const { from, to } = cutAround(passage, start);
    const parts: Excerpt['parts'] = [];
    const add = (text: string, isMatch: boolean) => { if (text) parts.push({ text: text.replace(/\s+/g, ' '), isMatch }); };
    let done = from;
    for (const mark of marks) {
      if (mark.end <= from || mark.start >= to) continue;
      const markStart = Math.max(from, mark.start);
      const markEnd = Math.min(to, mark.end);
      add(passage.slice(done, markStart), false);
      add(passage.slice(markStart, markEnd), true);
      done = markEnd;
    }
    add(passage.slice(done, to), false);
    if (from > 0) parts.unshift({ text: '…', isMatch: false });
    if (to < passage.length) parts.push({ text: '…', isMatch: false });
    return [{ start, end, parts }];
  });
}
