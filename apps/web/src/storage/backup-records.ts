import type {
  GraphicRegion, Locator, NormBox, PageEntry, PageWarning, SourcePage, TextRange, TextRun,
} from '../document/model';
import type { OutlineEntry } from '../document/chapters';
import type { StoredPage } from './book-pages';
import type { StoredBook, TextState } from './library-db';
import type { Asset, BookDetails, Collection, Correction, OwnField, Preference, ReadingCoverage, ReadingSession, Tag } from './library-records';
import { isLogicalId } from './logical-id';
import type { Annotation, ReadingPosition } from './reading';
import { isSha256 } from './backup-format';
import type { RecordKind } from './backup-format';

/*
 * What a record of a backup has to look like. Each reader builds a new value from checked fields, so
 * nothing else of the file gets into the library. The types below ask for every field of a record:
 * when a record type gets a new field, this file does not compile until the backup knows it too.
 */

/** A book without what belongs to one device only. */
export type BackupBook = Omit<StoredBook, 'fileId' | 'store' | 'damaged'>;
/** The file itself is an entry of its own. */
export type BackupAsset = Omit<Asset, 'blob'> & { type: string; size: number };
export type BackupPage = Omit<StoredPage, 'bookId'>;

export type BackupRecords = {
  books: BackupBook[];
  collections: Collection[];
  tags: Tag[];
  details: BookDetails[];
  annotations: Annotation[];
  positions: ReadingPosition[];
  sessions: ReadingSession[];
  coverage: ReadingCoverage[];
  corrections: Correction[];
  preferences: Preference[];
  assets: BackupAsset[];
};

/** Fails with a TypeError when the value is not what it should be. */
export type Read<T> = (value: unknown) => T;

function refuse(): never {
  throw new TypeError('This record is not valid.');
}

type Shape<T> = { [Key in keyof T]-?: Record<never, never> extends Pick<T, Key> ? Read<T[Key] | undefined> : Read<T[Key]> };

function object<T extends object>(shape: Shape<T>): Read<T> {
  const fields = Object.entries(shape) as [string, Read<unknown>][];
  return (value) => {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) refuse();
    const result: Record<string, unknown> = {};
    for (const [name, read] of fields) {
      const field = read(Object.hasOwn(value, name) ? (value as Record<string, unknown>)[name] : undefined);
      if (field !== undefined) result[name] = field;
    }
    return result as T;
  };
}

const optional = <T>(read: Read<T>): Read<T | undefined> => (value) => (value === undefined ? undefined : read(value));
const nullable = <T>(read: Read<T>): Read<T | null> => (value) => (value === null ? null : read(value));
const list = <T>(read: Read<T>, most: number): Read<T[]> => (value) => (Array.isArray(value) && value.length <= most ? value.map(read) : refuse());
const text = (most: number): Read<string> => (value) => (typeof value === 'string' && value.length <= most ? value : refuse());
const matching = (pattern: RegExp): Read<string> => (value) => (typeof value === 'string' && pattern.test(value) ? value : refuse());
const flag: Read<boolean> = (value) => (typeof value === 'boolean' ? value : refuse());
const only = (value: unknown): value is true => value === true;
const always: Read<true> = (value) => (only(value) ? value : refuse());
const oneOf = <const T extends string | number>(...known: T[]): Read<T> => (value) => known.find((other) => other === value) ?? refuse();
const number = (least: number, most: number): Read<number> => (value) => (
  typeof value === 'number' && value >= least && value <= most ? value : refuse()
);
const whole = (most: number, least = 0): Read<number> => (value) => (Number.isSafeInteger(value) ? number(least, most)(value) : refuse());

const id: Read<string> = (value) => (typeof value === 'string' && isLogicalId(value) ? value : refuse());
/** The last moment a Date can hold. */
const time = whole(8.64e15);
const pageIndex = whole(100_000);
const position = whole(1e9);
/** Parts of a page can lie outside of it. */
const place = number(-1e6, 1e6);
const longText = text(2_000_000);

const box: Read<NormBox> = (value) => {
  const [left, top, right, bottom, ...rest] = list(place, 4)(value);
  return left === undefined || top === undefined || right === undefined || bottom === undefined || rest.length > 0 ? refuse() : [left, top, right, bottom];
};
const interval: Read<[number, number]> = (value) => {
  const [start, end] = list(pageIndex, 2)(value);
  return start === undefined || end === undefined || end < start ? refuse() : [start, end];
};

const locator = object<Locator>({
  revisionId: text(200),
  ranges: list(object<TextRange>({ blockId: text(200), start: position, end: position }), 10_000),
  quote: object<Locator['quote']>({ exact: longText, prefix: text(10_000), suffix: text(10_000) }),
  source: list(object<Locator['source'][number]>({ pageIndex, boxes: list(box, 100_000) }), 10_000),
});

const book = object<BackupBook>({
  id,
  name: text(4096),
  size: whole(Number.MAX_SAFE_INTEGER, 1),
  sha256: (value) => (isSha256(value) ? value : refuse()),
  addedAt: time,
  pageCount: nullable(whole(100_000, 1)),
  problem: nullable(oneOf('password', 'unreadable-pdf')),
  text: object<TextState>({
    extraction: whole(1e6), ocr: whole(1e6), nextPage: pageIndex, savedPages: pageIndex, failedPages: list(pageIndex, 100_000),
  }),
});

const details = object<BookDetails>({
  bookId: id,
  title: nullable(text(4096)),
  author: nullable(text(4096)),
  foundTitle: nullable(text(4096)),
  foundAuthor: nullable(text(4096)),
  foundIn: optional(nullable(text(100))),
  coverId: nullable(id),
  isOwnCover: flag,
  isFavorite: flag,
  status: nullable(oneOf('unread', 'reading', 'finished')),
  collectionIds: list(id, 10_000),
  tagIds: list(id, 10_000),
  lastOpenedAt: nullable(time),
  updatedAt: time,
  changedAt: optional(object<Partial<Record<OwnField, number>>>({
    title: optional(time), author: optional(time), isFavorite: optional(time), status: optional(time), cover: optional(time),
  })),
});

const annotation = object<Annotation>({
  id, bookId: id, kind: oneOf('highlight', 'bookmark'), locator,
  color: optional(oneOf('yellow', 'green', 'blue', 'pink')), note: optional(longText), createdAt: time, updatedAt: time,
  changedAt: optional(object<NonNullable<Annotation['changedAt']>>({ color: optional(time), note: optional(time) })),
});

const correction = object<Correction>({
  id, bookId: id, locator, text: longText, history: list(object<Correction['history'][number]>({ text: longText, at: time }), 1000),
  createdAt: time, updatedAt: time,
});

const session = object<ReadingSession>({
  id, bookId: id, startedAt: time, endedAt: time, activeMs: whole(1e12),
  localDate: matching(/^\d{4,6}-\d\d-\d\d$/), timeZone: text(100),
});

const coverage = object<ReadingCoverage>({
  bookId: id, pages: list(interval, 100_000), pageCount: pageIndex, chapters: optional(list(interval, 100_000)), updatedAt: time,
});

const maxDepth = 16;
/** These names reach the inner workings of every object when somebody copies them carelessly. */
const reservedNames = new Set(['__proto__', 'constructor', 'prototype']);

/** Plain data of any shape. The part of the app that owns a setting checks what it means. */
function plainData(value: unknown, depth = 0): unknown {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : refuse();
  if (typeof value !== 'object' || depth > maxDepth) refuse();
  if (Array.isArray(value)) return value.map((part) => plainData(part, depth + 1));
  const result: Record<string, unknown> = {};
  for (const [name, part] of Object.entries(value)) {
    if (reservedNames.has(name)) refuse();
    result[name] = plainData(part, depth + 1);
  }
  return result;
}

const preference = object<Preference>({
  id: matching(/^[\w:./-]{1,200}$/),
  value: (value) => (value === undefined ? refuse() : plainData(value)),
  updatedAt: time,
});

const asset = object<BackupAsset>({
  id, kind: oneOf('cover', 'scene'), bookId: optional(id), type: text(100), size: whole(Number.MAX_SAFE_INTEGER), createdAt: time,
});

export const readRecord: { [Kind in RecordKind]: Read<BackupRecords[Kind][number]> } = {
  books: book,
  collections: object<Collection>({ id, name: text(1000), createdAt: time, updatedAt: time }),
  tags: object<Tag>({ id, name: text(1000), key: text(1000), createdAt: time, updatedAt: optional(time) }),
  details,
  annotations: annotation,
  positions: object<ReadingPosition>({ bookId: id, mode: oneOf('text', 'original'), locator, updatedAt: time, adviceSeen: optional(always) }),
  sessions: session,
  coverage,
  corrections: correction,
  preferences: preference,
  assets: asset,
};

const warnings: Record<PageWarning, true> = {
  'text-truncated': true, 'text-unreadable': true, 'graphics-unreadable': true, 'low-confidence-ocr': true, 'ocr-required': true,
  'ocr-failed': true, 'uncertain-order': true, 'annotations-not-in-text': true, 'page-damaged': true, 'damage-unchecked': true,
  'meaning-marks-lost': true, 'graphics-omitted': true, 'prose-in-picture': true, 'possible-garbled-text': true,
};

const run = object<TextRun>({
  text: longText, bbox: box, origin: oneOf('digital', 'ocr'), fontSize: place, fontName: optional(text(1000)), bold: optional(flag),
  italic: optional(flag), monospaced: optional(always), confidence: optional(place), struck: optional(always), angle: optional(place), unsure: optional(always),
});

const graphic = object<GraphicRegion>({
  kind: oneOf('image', 'vector'), bbox: box, hiddenText: optional(always), mark: optional(place), missing: optional(always),
  parts: optional(list(box, 1_000_000)),
});

const sourcePage = object<SourcePage>({
  pageIndex, width: place, height: place, rotation: optional(oneOf(0, 90, 180, 270)), runs: list(run, 1_000_000), unseen: optional(list(run, 1_000_000)),
  graphics: list(graphic, 1_000_000),
  entries: optional(list(object<PageEntry>({ bbox: box, text: optional(longText), tickBox: optional(always) }), 1_000_000)),
  unreadInk: optional(list(box, 1_000_000)),
  warnings: list(oneOf(...Object.keys(warnings) as PageWarning[]), 1000),
});

const outlineEntry = object<OutlineEntry>({ title: longText, level: whole(1000), pageIndex, top: optional(place) });

export const readPage = object<BackupPage>({
  pageIndex, page: sourcePage, extraction: whole(1e6), ocr: nullable(whole(1e6)), failed: flag, outline: optional(list(outlineEntry, 100_000)),
});
