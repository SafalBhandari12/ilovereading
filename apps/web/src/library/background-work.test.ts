import { expect, it } from 'vitest';
import { textVersions } from '../storage/book-pages';
import type { StoredBook } from '../storage/library-db';
import { nextText } from './background-work';

const book = (id: string, addedAt: number, change: Partial<StoredBook> = {}, text: Partial<StoredBook['text']> = {}): StoredBook => ({
  id, addedAt, fileId: id, store: 'opfs', name: `${id}.pdf`, size: 1, sha256: id, pageCount: 2, damaged: false, problem: null, ...change,
  text: { extraction: textVersions.extraction, ocr: textVersions.ocr, nextPage: 0, savedPages: 0, failedPages: [], ...text },
});
const done = { nextPage: 2, savedPages: 2 };
const on = { isOn: true, failed: new Map() };
const nobody = new Set<string>();

it('takes the oldest book without a text first, and better texts last', () => {
  const old = book('old', 1, {}, { extraction: 0, savedPages: 2 });
  expect(nextText([old, book('b', 3), book('a', 2), book('ready', 0, {}, done)], on, nobody, null)?.id).toBe('a');
  expect(nextText([old, book('ready', 0, {}, done)], on, nobody, null)?.id).toBe('old');
  expect(nextText([book('ready', 0, {}, done)], on, nobody, null)).toBeUndefined();
});

it('leaves out locked, damaged, failed and open books', () => {
  const books = [book('locked', 1, { problem: 'password' }), book('broken', 2, { problem: 'unreadable-pdf' }), book('damaged', 3, { damaged: true }), book('failed', 4), book('open', 5)];
  expect(nextText(books, { isOn: true, failed: new Map([['failed', 'io']]) }, new Set(books.map(({ id }) => id)), 'open')).toBeUndefined();
});

it('does what somebody asks for even when it is switched off', () => {
  const books = [book('a', 1), book('b', 2), book('gaps', 3, {}, { ...done, failedPages: [1] })];
  const off = { isOn: false, failed: new Map() };
  expect(nextText(books, off, nobody, null)).toBeUndefined();
  expect(nextText(books, off, new Set(['b']), null)?.id).toBe('b');
  expect(nextText(books, on, new Set(['gaps']), null)?.id).toBe('gaps');
});
