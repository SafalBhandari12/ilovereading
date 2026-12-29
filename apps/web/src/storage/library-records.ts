import type { Locator } from '../document/model';

/** What the reader calls a book and how they file it. Absent until something was changed or learned. */
export type BookDetails = {
  bookId: string;
  /** Null means: use what the PDF or its file name says. */
  title: string | null;
  author: string | null;
  /** Found in the PDF, shown until the reader writes their own. */
  foundTitle: string | null;
  foundAuthor: string | null;
  /** The stored file that was searched for a title, an author and a cover. A repaired file is searched again. */
  foundIn?: string | null;
  /** An asset id. Null when there is no cover yet. */
  coverId: string | null;
  isOwnCover: boolean;
  isFavorite: boolean;
  /** Chosen by the reader. Null means that it follows from the progress. */
  status: ReadingStatus | null;
  collectionIds: string[];
  tagIds: string[];
  lastOpenedAt: number | null;
  /** The last write of any kind, also by the app itself. It says nothing about what the reader did. */
  updatedAt: number;
  /**
   * When the reader chose each of these, also when they emptied it. A field without a time was never
   * chosen, or by a version that did not write this down. Then its value tells: a set one was chosen.
   */
  changedAt?: Partial<Record<OwnField, number>>;
};

/** What the app never changes by itself once the reader chose it. */
export type OwnField = 'title' | 'author' | 'isFavorite' | 'status' | 'cover';
export type ReadingStatus = 'unread' | 'reading' | 'finished';

export type Collection = { id: string; name: string; createdAt: number; updatedAt: number };
/** `key` is the name in one spelling, so that “Poetry” and “poetry ” are the same tag. */
export type Tag = { id: string; name: string; key: string; createdAt: number; /** Set when it was renamed. */ updatedAt?: number };

/** One stretch of reading. `activeMs` leaves out pauses. */
export type ReadingSession = {
  id: string;
  bookId: string;
  startedAt: number;
  endedAt: number;
  activeMs: number;
  /** The day it started on, as YYYY-MM-DD in the time zone of then. */
  localDate: string;
  timeZone: string;
};

/** Which parts of a book were on screen long enough to be read. Zero-based pages of the PDF, end exclusive, merged and sorted. */
export type ReadingCoverage = {
  bookId: string;
  pages: [start: number, end: number][];
  pageCount: number;
  /** The outermost chapters as ranges of pages, once the reader knew them. */
  chapters?: [start: number, end: number][];
  updatedAt: number;
};

/** The reader's own wording for a passage. The extracted text stays as it is. */
export type Correction = {
  id: string;
  bookId: string;
  /** The whole passage as it was extracted. */
  locator: Locator;
  text: string;
  /** Earlier wordings, newest last, for undo. */
  history: { text: string; at: number }[];
  createdAt: number;
  updatedAt: number;
};

/** One settings object each. The part of the app that owns an id checks and repairs its value. */
export type Preference = { id: string; value: unknown; updatedAt: number };

/** Settings that belong to one book use this id. */
export const bookPreference = (bookId: string) => `book:${bookId}`;
/** All corrections of one book that are still being typed. */
export const correctionDraftPreference = (bookId: string) => `book:${bookId}:correction:drafts`;
/** A note that is still being typed. Null for a passage without a note so far. */
export const noteDraftPreference = (bookId: string, annotationId: string | null) => `book:${bookId}:note:${annotationId ?? 'new'}`;

/** Small files: covers, and the reader's own pictures and sounds. */
export type Asset = {
  id: string;
  /** A `text` is the built text of a book, see built-texts.ts. It is safe to delete and never belongs in a backup. */
  kind: 'cover' | 'scene' | 'text';
  /** Set for files that go when the book goes. */
  bookId?: string;
  blob: Blob;
  createdAt: number;
};

/** How an asset is stored, see assets.ts. A record of an older version holds the Blob itself. */
export type StoredAsset = Omit<Asset, 'blob'> & ({ bytes: ArrayBuffer; type: string } | { blob: Blob });

/** Built from the pages of a book and safe to delete. The search owns the shape of `value`. */
export type SearchPart = { bookId: string; part: number; value: unknown };

export type BackupRecord = { id: string; at: number; kind: 'full' | 'notes'; status: 'saved' | 'started'; size: number | null };
/** Kept beside the drafts, see waiting-files.ts. */
export type WaitingFiles = { id: string; names: string[]; startedAt: number; updatedAt: number };
/** `kind` is one of feedback/message.ts, or missing when none was chosen. */
export type FeedbackDraft = { id: string; kind?: string; text: string; diagnostics: string | null; createdAt: number; updatedAt: number };
