import { describe, expect, it } from 'vitest';
import type { SourcePage } from '../document/model';
import { advance, isCurrent, isReadable, isUpToDate, textVersions } from './book-pages';
import { bookFromV1, noText } from './library-db';
import type { SavedPage, StoredBook, TextState } from './library-db';
import { savedPage } from './prepare-book';

const page = (pageIndex: number, text = 'old'): SourcePage => ({
  pageIndex, width: 612, height: 792, graphics: [], warnings: [],
  runs: [{ text, bbox: [0, 0, 1, 0.1], fontSize: 12, fontName: 'f', direction: 'ltr', hasEol: true }] as unknown as SourcePage['runs'],
});
const saved = (change: Partial<SavedPage> = {}): SavedPage => ({
  bookId: 'b', pageIndex: 0, page: page(0), extraction: textVersions.extraction, ocr: null, failed: false, ...change,
});
const book = (text: Partial<TextState>, pageCount: number | null = 3): StoredBook => ({
  id: 'b', fileId: 'f', store: 'opfs', name: 'a.pdf', size: 1, sha256: '0', addedAt: 1, pageCount, damaged: false, problem: null,
  text: { ...noText, ...textVersions, ...text },
});

describe('the state of the text', () => {
  it('moves the resume point one page at a time and remembers failed pages', () => {
    let text: TextState | null = { ...noText, ...textVersions };
    text = advance(text, 0, false)!;
    text = advance(text, 1, true)!;
    expect(text).toMatchObject({ nextPage: 2, savedPages: 2, failedPages: [1] });
    // A page that failed may be read again. It does not move the resume point.
    expect(advance(text, 1, false)).toMatchObject({ nextPage: 2, savedPages: 2, failedPages: [] });
    // Another tab went further, or this page was never due.
    expect(advance(text, 0, false)).toBeNull();
    expect(advance(text, 3, false)).toBeNull();
  });

  it('keeps the book readable while a newer version replaces its pages', () => {
    const started = { ...noText, ...textVersions, savedPages: 3 };
    expect(isReadable(book(started))).toBe(true);
    expect(isUpToDate(book(started))).toBe(false);
    const next = advance(started, 0, false)!;
    expect(next).toMatchObject({ nextPage: 1, savedPages: 3 });
    expect(isUpToDate(book({ ...next, nextPage: 3 }))).toBe(true);
    expect(isUpToDate(book({ ...next, nextPage: 3, ocr: 0 }))).toBe(false);
    expect(isReadable(book({ savedPages: 2 }))).toBe(false);
    expect(isReadable(book({}, null))).toBe(false);
  });
});

describe('versions of a page', () => {
  it('reads digital pages again for a new extraction and scanned pages only for a new recognition', () => {
    expect(isCurrent(saved())).toBe(true);
    expect(isCurrent(saved({ extraction: 0 }))).toBe(false);
    expect(isCurrent(saved({ extraction: 0, ocr: textVersions.ocr }))).toBe(true);
    expect(isCurrent(saved({ ocr: 0 }))).toBe(false);
  });

  it('never replaces a good result by a failure', () => {
    const old = saved({ extraction: 0, page: page(0, 'good') });
    const failure = { page: page(0, ''), recognized: false, failed: true };
    expect(savedPage('b', failure, old)).toEqual({ ...old, extraction: textVersions.extraction });
    expect(savedPage('b', failure, saved({ failed: true }))).toMatchObject({ failed: true, page: failure.page });
    expect(savedPage('b', failure, undefined)).toMatchObject({ failed: true });
    expect(savedPage('b', { ...failure, recognized: true, failed: false }, old)).toMatchObject({ failed: false, ocr: textVersions.ocr, page: failure.page });
  });
});

it('turns a book of version 1 into one whose text is still to be read', () => {
  const old = {
    id: 'b', fileId: 'f', store: 'opfs' as const, name: 'a.pdf', size: 1, sha256: '0', addedAt: 1, pageCount: 3, damaged: false,
    processedPages: 3, failedPages: 0, damagedPages: 0,
  };
  expect(bookFromV1({ ...old, problem: 'password' })).toEqual({
    id: 'b', fileId: 'f', store: 'opfs', name: 'a.pdf', size: 1, sha256: '0', addedAt: 1, pageCount: 3, damaged: false,
    problem: 'password', text: noText,
  });
  expect(bookFromV1({ ...old, problem: 'slow' }).problem).toBeNull();
});
