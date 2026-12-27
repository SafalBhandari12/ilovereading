import { describe, expect, it } from 'vitest';
import type { Annotation } from '../storage/reading';
import { exportName, notesAsJson, notesAsMarkdown } from './export-notes';
import type { NotesFile } from './export-notes';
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

describe('export', () => {
  const book = {
    title: 'On *Growth*', author: 'D. Thompson', pageCount: 9, sha256: 'abc',
    annotations: [
      note({ page: 2, quote: '# not a title\n1. not a list', note: 'First line\nsecond <b>', color: 'green', createdAt: 0, updatedAt: 0 }).annotation,
      note({ kind: 'bookmark', page: 0, quote: '', createdAt: 0, updatedAt: 0 }).annotation,
    ],
  };

  it('ends a bookmark at a whole word in Markdown, and keeps the record in JSON', () => {
    const { annotation } = note({ kind: 'bookmark', quote: 'who did not h' });
    annotation.locator.quote.suffix = 'urry home.';
    const books = [{ ...book, annotations: [annotation] }];
    expect(notesAsMarkdown(books, 'today')).toContain('> who did not…');
    expect((JSON.parse(notesAsJson(books, 0)) as NotesFile).books[0]!.notes[0]!.quote).toBe('who did not h');
  });

  it('writes Markdown that keeps the words of the book as words', () => {
    expect(notesAsMarkdown([book], '2026-12-26')).toBe([
      '# Notes and highlights', '', 'Exported on 2026-12-26', '', '## On \\*Growth\\*', '', 'By D. Thompson', '',
      '**Page 1 · Bookmark**', '', '**Page 3 · Note · Green**', '', '> \\# not a title', '> 1\\. not a list', '', 'First line  ', 'second \\<b\\>', '',
    ].join('\n'));
  });

  it('writes JSON with a version and everything needed to find the place again', () => {
    const file = JSON.parse(notesAsJson([book], 0)) as NotesFile;
    expect(file).toMatchObject({ format: 'reader-notes', version: 1, exportedAt: '1970-01-01T00:00:00.000Z' });
    expect(file.books[0]).toMatchObject({ title: 'On *Growth*', sha256: 'abc' });
    expect(file.books[0]!.notes[1]).toMatchObject({ kind: 'note', page: 3, color: 'green', note: 'First line\nsecond <b>', locator: book.annotations[0]!.locator });
    expect(file.books[0]!.notes[0]).toMatchObject({ kind: 'bookmark', note: null, color: null });
  });

  it('makes file names that every system takes', () => {
    expect(exportName('What? A/B: "C".', '2026-12-26', 'md')).toBe('Notes - What A B C - 2026-12-26.md');
    expect(exportName(null, '2026-12-26', 'json')).toBe('Notes - all books - 2026-12-26.json');
    expect(exportName('???', '2026-12-26', 'json')).toBe('Notes - Book - 2026-12-26.json');
  });
});
