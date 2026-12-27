import { describe, expect, test } from 'vitest';
import { BackupError } from './backup-error';
import { parseLine, readLines } from './backup-check';
import { daysWithoutBackup } from './backup-history';
import { formatName, formatVersion, kindOfPath, readManifest, recordKinds } from './backup-format';
import { readPage, readRecord } from './backup-records';
import { textWith } from './backup-restore';
import { noText } from './library-db';

const id = '00000000-0000-4000-8000-000000000001';
const sha = 'a'.repeat(64);
const locator = { revisionId: 'r', ranges: [{ blockId: 'b', start: 0, end: 4 }], quote: { exact: 'word', prefix: '', suffix: '' }, source: [{ pageIndex: 0, boxes: [[0, 0, 1, 1]] }] };
const annotation = { id, bookId: id, kind: 'highlight', locator, color: 'blue', note: '<img src=x onerror=alert(1)>', createdAt: 1, updatedAt: 2 };
const parse = (value: unknown, kind: keyof typeof readRecord = 'annotations') => parseLine<unknown>(typeof value === 'string' ? value : JSON.stringify(value), readRecord[kind]);

describe('records from a backup', () => {
  test('keep their text as text', () => { expect(parse(annotation)).toEqual(annotation); });

  test('lose every field that the app does not know', () => {
    expect(parse({ ...annotation, isAdmin: true })).toEqual(annotation);
    const polluted = parse(JSON.stringify(annotation).replace('{', '{"__proto__":{"isAdmin":true},'));
    expect(polluted).toEqual(annotation);
    expect((polluted as { isAdmin?: boolean }).isAdmin).toBeUndefined();
  });

  test.each([
    ['an id that is a path', { id: '../../books' }], ['a missing field', { createdAt: undefined }], ['an unknown colour', { color: 'url(//evil)' }],
    ['a time that is text', { createdAt: '1' }], ['a time beyond every calendar', { createdAt: 1e300 }], ['a place that is no box', { locator: { ...locator, source: [{ pageIndex: 0, boxes: [[1, 2]] }] } }],
    ['a page before the first', { locator: { ...locator, source: [{ pageIndex: -1, boxes: [] }] } }], ['a list for an object', { locator: [] }],
  ])('with %s are refused', (_, change) => { expect(parse({ ...annotation, ...change })).toBeUndefined(); });

  test('a place keeps that advice was answered, and nothing else in its stead', () => {
    const position = { bookId: id, mode: 'text', locator, updatedAt: 1 };
    expect(parse(position, 'positions')).toEqual(position);
    expect(parse({ ...position, adviceSeen: true }, 'positions')).toEqual({ ...position, adviceSeen: true });
    for (const adviceSeen of [false, 1, 'yes', null]) expect(parse({ ...position, adviceSeen }, 'positions')).toBeUndefined();
  });

  test('that are not JSON, or no object, are refused', () => {
    for (const line of ['', '{', 'null', '[]', '"text"', '1']) expect(parse(line)).toBeUndefined();
  });

  test('settings may have any shape, but no dangerous names and no endless depth', () => {
    const setting = (value: string) => parse(`{"id":"reader","updatedAt":1,"value":${value}}`, 'preferences');
    expect(setting('{"a":[1,{"b":null}]}')).toEqual({ id: 'reader', updatedAt: 1, value: { a: [1, { b: null }] } });
    for (const name of ['__proto__', 'constructor', 'prototype']) expect(setting(`{"a":{"${name}":{"x":1}}}`)).toBeUndefined();
    expect(setting('['.repeat(50) + ']'.repeat(50))).toBeUndefined();
    expect(parse({ id: 'x y', updatedAt: 1, value: 1 }, 'preferences')).toBeUndefined();
  });

  test('a page keeps what the text is built from', () => {
    const page = {
      pageIndex: 0, extraction: 1, ocr: null, failed: false,
      page: { pageIndex: 0, width: 1, height: 1, runs: [{ text: 'a', bbox: [0, 0, 1, 1], origin: 'digital', fontSize: 0.1, struck: true }], graphics: [], warnings: ['ocr-required'] },
    };
    expect(readPage(page)).toEqual(page);
    expect(() => readPage({ ...page, page: { ...page.page, warnings: ['new'] } })).toThrow(TypeError);
  });
});

describe('the manifest', () => {
  const manifest = { format: formatName, formatVersion, appVersion: '1', createdAt: 1, hasPages: true, missingOriginals: [sha], counts: Object.fromEntries(recordKinds.map((kind) => [kind, 0])), entries: [{ path: 'README.txt', size: 1, sha256: sha }] };
  const problem = (change: object) => {
    try {
      readManifest(JSON.stringify({ ...manifest, ...change }));
      return 'fine';
    } catch (error) {
      return error instanceof BackupError ? error.problem : String(error);
    }
  };
  test('is read back as it was written', () => { expect(readManifest(JSON.stringify(manifest))).toEqual(manifest); });
  test.each([
    [{ formatVersion: formatVersion + 1 }, 'newer'], [{ formatVersion: formatVersion + 1, entries: 'of another kind' }, 'newer'], [{ format: 'other' }, 'not-a-backup'],
    [{ formatVersion: '1' }, 'not-a-backup'], [{ counts: { books: 1 } }, 'damaged'], [{ entries: [{ path: 'a', size: -1, sha256: sha }] }, 'damaged'], [{ createdAt: 1e20 }, 'damaged'],
  ])('%j is refused as %s', (change, expected) => { expect(problem(change)).toBe(expected); });
});

test('only names that a backup has are known', () => {
  expect(kindOfPath(`originals/${sha}.pdf`)).toEqual({ kind: 'original', id: sha });
  expect(kindOfPath('records/books.jsonl')).toEqual({ kind: 'records', of: 'books' });
  for (const path of [`originals/${sha}`, `originals/${sha}.exe`, `pages/${sha}.jsonl`, `assets/${id}.pdf`, 'records/search.jsonl', 'originals/../x.pdf']) expect(kindOfPath(path)).toBeUndefined();
});

test('lines are split wherever the pieces end, and a line without an end is stopped', async () => {
  const bytes = new TextEncoder().encode('{"a":"é"}\n\n{"b":2}');
  const split = async (size: number, max = 100) => {
    async function* chunks() { for (let at = 0; at < bytes.length; at += size) yield bytes.slice(at, at + size); }
    const lines: string[] = [];
    for await (const line of readLines(chunks(), max)) lines.push(line);
    return lines;
  };
  for (const size of [1, 3, 100]) expect(await split(size)).toEqual(['{"a":"é"}', '{"b":2}']);
  await expect(split(1, 5)).rejects.toMatchObject({ problem: 'too-large' });
});

describe('pages added to a book', () => {
  const theirs = { extraction: 2, ocr: 1, nextPage: 10, savedPages: 10, failedPages: [4] };
  test('make a new book ready step by step', () => {
    const half = textWith(noText, theirs, 5);
    expect(half).toEqual({ ...theirs, nextPage: 5, savedPages: 5 });
    expect(textWith(half, theirs, 10)).toEqual(theirs);
  });
  test('do not touch what is here already', () => {
    const own = { extraction: 3, ocr: 1, nextPage: 6, savedPages: 6, failedPages: [] };
    expect(textWith(own, theirs, 5)).toBe(own);
    // The other pages are of an older version, so the app reads them again.
    expect(textWith(own, theirs, 10)).toEqual({ ...own, savedPages: 10 });
  });
});

test('the reminder waits for the chosen number of days and stays away when it should', () => {
  const day = 24 * 60 * 60 * 1000;
  const reminder = { days: 7, quietUntil: 0 } as const;
  expect(daysWithoutBackup(reminder, undefined, undefined, 100 * day)).toBeNull();
  expect(daysWithoutBackup(reminder, undefined, 0, 6.9 * day)).toBeNull();
  expect(daysWithoutBackup(reminder, undefined, 0, 7 * day)).toBe(7);
  expect(daysWithoutBackup(reminder, 95 * day, 0, 100 * day)).toBeNull();
  expect(daysWithoutBackup({ ...reminder, days: 0 }, undefined, 0, 100 * day)).toBeNull();
  expect(daysWithoutBackup({ ...reminder, quietUntil: 101 * day }, undefined, 0, 100 * day)).toBeNull();
});
