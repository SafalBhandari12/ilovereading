import { describe, expect, it } from 'vitest';
import type { Annotation } from '../storage/reading';
import { filterNotes, groupByBook, kindOf, noFilter, shorten, sortByPlace, wordsOf } from './note-items';

let count = 0;
function note(change: Partial<Annotation> & { quote?: string; page?: number; top?: number } = {}): { annotation: Annotation } {
  count += 1;
  const { quote = 'some words', page = 0, top = 0.5, ...annotation } = change;
  return {
    annotation: {
      id: `n${count}`, bookId: 'a', kind: 'highlight', createdAt: count, updatedAt: count,
      locator: { revisionId: '', ranges: [], quote: { exact: quote, prefix: '', suffix: '' }, source: [{ pageIndex: page, boxes: [[0.1, top, 0.9, top + 0.02]] }] },
      ...annotation,
    },
  };
}
const ids = (items: readonly { annotation: Annotation }[]) => items.map(({ annotation }) => annotation.id);

describe('note items', () => {
  it('calls a highlight with text a note', () => {
    expect(kindOf({ kind: 'highlight' })).toBe('highlight');
    expect(kindOf({ kind: 'highlight', note: '  ' })).toBe('highlight');
    expect(kindOf({ kind: 'highlight', note: 'why?' })).toBe('note');
    expect(kindOf({ kind: 'bookmark', note: 'here' })).toBe('bookmark');
  });

  it('filters by kind, colour, book and words', () => {
    const items = [note({ color: 'blue' }), note({ note: 'Naïve  idea' }), note({ kind: 'bookmark', bookId: 'b' })];
    const found = (change: Partial<typeof noFilter>) => ids(filterNotes(items, { ...noFilter, ...change }));
    const [blue, noted, mark] = ids(items);
    expect(found({})).toEqual([blue, noted, mark]);
    expect(found({ color: 'yellow' })).toEqual([noted]);
    expect(found({ color: 'blue' })).toEqual([blue]);
    expect(found({ kind: 'bookmark' })).toEqual([mark]);
    expect(found({ bookId: 'a', text: 'NAIVE idea' })).toEqual([noted]);
    expect(found({ text: 'nowhere' })).toEqual([]);
  });

  it('sorts by the place in the book, those without a place last', () => {
    const [third, first, second, lost] = [note({ page: 4 }), note({ page: 1, top: 0.1 }), note({ page: 1, top: 0.7 }), note()];
    lost.annotation.locator.source = [];
    expect(ids(sortByPlace([third, lost, second, first]))).toEqual(ids([first, second, third, lost]));
  });

  it('puts the book with the latest change first', () => {
    const items = [note({ bookId: 'a' }), note({ bookId: 'b' }), note({ bookId: 'a', updatedAt: 1000 })];
    expect(groupByBook(items).map(({ bookId }) => bookId)).toEqual(['a', 'b']);
  });

  it('ends the words of a bookmark at a whole word, and never changes the record', () => {
    const bookmark = (exact: string, suffix: string, kind: Annotation['kind'] = 'bookmark') => (
      { kind, locator: { revisionId: '', ranges: [], quote: { exact, prefix: '', suffix }, source: [] } });
    const cut = bookmark('the calm woman who did not h', 'urry home.');
    expect(wordsOf(cut)).toBe('the calm woman who did not…');
    expect(cut.locator.quote.exact).toBe('the calm woman who did not h');
    // The letters ended with a word, and the passage goes on.
    expect(wordsOf(bookmark('the calm woman who did not', ' hurry home.'))).toBe('the calm woman who did not…');
    expect(wordsOf(bookmark('the calm woman, ', 'who did'))).toBe('the calm woman…');
    // The passage or the book ends here.
    expect(wordsOf(bookmark('She did not hurry.', '\nThe next passage'))).toBe('She did not hurry.');
    expect(wordsOf(bookmark('She did not hurry.', ''))).toBe('She did not hurry.');
    expect(wordsOf(bookmark('She did not hurry.', ''), 10)).toBe('She did…');
    expect(wordsOf(bookmark('Donaudampf', 'schifffahrt'))).toBe('Donaudampf…');
    expect(wordsOf(bookmark('', ''))).toBe('');
    // Somebody chose where a highlight ends.
    expect(wordsOf(bookmark('did not h', 'urry', 'highlight'))).toBe('did not h');
  });

  it('shortens between whole characters', () => {
    expect(shorten('a \u{1F600}\u{1F600} b', 3)).toBe('a \u{1F600}…');
  });
});
