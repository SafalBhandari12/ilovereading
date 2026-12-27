import { useSyncExternalStore } from 'react';
import { bookOf } from '../route';
import { beginAttempt, endAttempt } from '../storage/attempts';
import { isUpToDate } from '../storage/book-pages';
import { booksWithoutIndex, updateSearchIndex } from '../search/update-index';
import { announce, onAnyChange } from '../storage/changes';
import { saveFound } from '../storage/details';
import { toStorageError } from '../storage/errors';
import type { StorageErrorCode } from '../storage/errors';
import type { StoredBook } from '../storage/library-db';
import { readLibrary } from '../storage/library-list';
import type { LibraryRecords } from '../storage/library-list';
import { addingLock, hasLocks, holding, processingLock, readingLock, whenUnused } from '../storage/locks';
import { readPreference, savePreference } from '../storage/preferences';
import { prepareBook } from '../storage/prepare-book';
import { whenStorageIsReady } from '../storage/use-storage-start';
import { findDetails, nothingFound } from './find-details';
import { isImporting, onImportChange } from './import-queue';
import { isSomebodyReading, watchReading } from './reading-watch';

/**
 * Work on closed books while the app is open: titles and covers first, then the text of one book
 * after another, then the search indexes that are missing. One tab does it for all and tells the others how it stands. Each finished page is stored, so stopping costs one page.
 */
export type Background = {
  /** The reader's setting for texts. Titles and covers are always found. */
  isOn: boolean;
  /** False until the setting was read. */
  isRead: boolean;
  /** The text being prepared now, perhaps by another tab. */
  work: { bookId: string; done: number; total: number } | null;
  /** Somebody reads or books are being added in some tab, so texts wait. */
  isPaused: boolean;
  /** Books that stay as they are until somebody asks for another try. */
  failed: ReadonlyMap<string, StorageErrorCode>;
  /** Asked for by hand in any tab, so also done when the setting is off. These read failed pages again. */
  asked: ReadonlySet<string>;
};

const settingId = 'preparation';
const checkMs = 500;
/** A scanned page takes seconds. Nothing takes this long unless it is stuck. */
const stuckMs = 5 * 60_000;

let background: Background = { isOn: true, isRead: false, work: null, isPaused: false, failed: new Map(), asked: new Set() };
const undetailed = new Set<string>();
const listeners = new Set<() => void>();
let current: { bookId: string; stop: AbortController } | null = null;
let wake: () => void = () => undefined;
/** Whether this is the tab that does the work. The others only show what it tells them. */
let isWorker = false;

function tell() {
  const { work, isPaused, failed, asked } = background;
  if (isWorker) announce({ kind: 'preparing', work, isPaused, failed: [...failed], asked: [...asked] });
}

function update(change: Partial<Background>) {
  background = { ...background, ...change };
  for (const listener of listeners) listener();
}

/** The same for what all tabs show. */
function updateAll(change: Partial<Pick<Background, 'work' | 'isPaused' | 'failed' | 'asked'>>) {
  update(change);
  tell();
}

export const useBackground = () => useSyncExternalStore(
  (listener) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
  () => background,
);

const pause = (ms: number) => new Promise<void>((resolve) => { window.setTimeout(resolve, ms); });

function setFailed(bookId: string, code: StorageErrorCode | null) {
  const failed = new Map(background.failed);
  if (code) failed.set(bookId, code);
  else failed.delete(bookId);
  updateAll({ failed });
}

/** Added, repaired and deleted books can solve these. */
function forgetSolved() {
  const failed = [...background.failed].filter(([, code]) => !['quota', 'missing', 'damaged'].includes(code));
  if (failed.length < background.failed.size) updateAll({ failed: new Map(failed) });
}

/** The setting as it is stored, and how often it was changed here. */
let storedSetting = true;
let settingChanges = 0;
let isSettingSaved = true;

async function readSetting() {
  const change = settingChanges;
  const saved = await readPreference(settingId);
  const isOn = !(typeof saved === 'object' && saved !== null && 'isOn' in saved && saved.isOn === false);
  // Read before the newest choice was stored.
  if (change !== settingChanges || !isSettingSaved) return;
  storedSetting = isOn;
  if (isOn !== background.isOn) update({ isOn });
  stopUnwanted();
}

/** Switched off, here or in another tab. */
function stopUnwanted() {
  if (!background.isOn && current && !background.asked.has(current.bookId)) current.stop.abort();
}

/** Shows the choice at once. When it cannot be stored, the one before comes back and this fails. */
export async function setPreparation(isOn: boolean) {
  settingChanges += 1;
  const change = settingChanges;
  isSettingSaved = false;
  update({ isOn });
  stopUnwanted();
  try {
    await savePreference(settingId, { isOn });
    storedSetting = isOn;
  } catch (error) {
    // A newer choice decides for itself.
    if (change === settingChanges) update({ isOn: storedSetting });
    throw error;
  } finally {
    if (change === settingChanges) isSettingSaved = true;
  }
  announce({ kind: 'details' });
}

/** Reads the text of a book now, or its failed pages again. Every tab remembers it, because any of them may go on with the work. */
export const prepareNow = (bookId: string) => announce({ kind: 'prepare', bookId });

/**
 * The lock that texts have to wait for, or null: somebody reads or adds files in any tab, or a reader
 * prepares its open book or waits for the one in work here.
 */
async function busyLock(): Promise<string | null> {
  if (!hasLocks()) return isSomebodyReading() ? readingLock : isImporting() ? addingLock : null;
  const { held = [], pending = [] } = await navigator.locks.query();
  const all = [...held, ...pending];
  const shared = [readingLock, addingLock].find((name) => all.some((lock) => lock.name === name && lock.mode === 'shared'));
  if (shared) return shared;
  const isText = ({ name = '' }: LockInfo) => name.startsWith(processingLock(''));
  const own = current && processingLock(current.bookId);
  return [...pending.filter(isText), ...held.filter((lock) => isText(lock) && lock.name !== own)][0]?.name ?? null;
}

/** Until the lock is free or something changed. */
async function waitFor(lock: string, changed: Promise<void>) {
  const stop = new AbortController();
  await Promise.race([whenUnused(lock, stop.signal), changed]).finally(() => stop.abort());
}

export function nextText(books: readonly StoredBook[], { isOn, failed }: Pick<Background, 'isOn' | 'failed'>, asked: ReadonlySet<string>, openId: string | null) {
  const possible = books.filter((book) => !book.damaged && book.problem === null && book.id !== openId && !failed.has(book.id));
  const isMissing = (book: StoredBook) => asked.has(book.id) && (!isUpToDate(book) || book.text.failedPages.length > 0);
  // Books without any text before those that only get a better one, in the order they were added.
  return possible.find(isMissing) ?? (isOn ? [...possible].filter((book) => !isUpToDate(book)).sort((a, b) => (
    Number(a.text.savedPages > 0 && a.text.nextPage === 0) - Number(b.text.savedPages > 0 && b.text.nextPage === 0) || a.addedAt - b.addedAt
  ))[0] : undefined);
}

function nextWithoutDetails({ books, details }: LibraryRecords) {
  return books.find((book) => !book.damaged && !undetailed.has(book.id) && details.get(book.id)?.foundIn !== book.fileId);
}

async function detail(book: StoredBook) {
  const job = 'background-details';
  try {
    if (!await beginAttempt(job, book.fileId, 0)) {
      await saveFound(book.id, book.fileId, nothingFound);
      return;
    }
    await findDetails(book);
  } catch {
    // Tried again at the next start.
    undetailed.add(book.id);
  }
  await endAttempt(job, book.fileId);
}

async function prepare({ id, text }: StoredBook) {
  const job = 'background-text';
  // Somebody who asks for it by hand has seen what happens.
  if (!background.asked.has(id) && !await beginAttempt(job, id, text.nextPage)) return setFailed(id, 'io');
  const stop = new AbortController();
  current = { bookId: id, stop };
  let lastProgress = performance.now();
  let isStuck = false;
  const watch = window.setInterval(() => {
    isStuck ||= performance.now() - lastProgress > stuckMs;
    if (isStuck) stop.abort();
    else void busyLock().then((lock) => { if (lock) stop.abort(); });
  }, checkMs);
  try {
    await prepareBook(id, {
      signal: stop.signal, retry: background.asked.has(id), onWaiting: () => stop.abort(),
      onProgress: ({ done, total }) => {
        lastProgress = performance.now();
        updateAll({ work: { bookId: id, done, total } });
      },
    });
    updateAll({ asked: new Set([...background.asked].filter((other) => other !== id)) });
    void updateSearchIndex(id);
  } catch (error) {
    const { code } = toStorageError(error);
    // A stopped book has its turn again later. A deleted, repaired or locked one is looked up anew.
    if (isStuck) setFailed(id, 'io');
    else if (!['cancelled', 'deleted', 'replaced', 'password'].includes(code)) setFailed(id, code);
  } finally {
    window.clearInterval(watch);
    current = null;
    await endAttempt(job, id);
    updateAll({ work: null });
    announce({ kind: 'details' });
  }
}

const setPaused = (isPaused: boolean) => { if (isPaused !== background.isPaused) updateAll({ isPaused }); };

/** Does one piece of work, or waits for the end of what is in its way. False when there is none. */
async function step(changed: Promise<void>): Promise<boolean> {
  // Even a cover could be felt in the tab where a page is turned.
  if (isSomebodyReading()) {
    setPaused(true);
    await waitFor(readingLock, new Promise(() => undefined));
    return true;
  }
  await readSetting();
  const records = await readLibrary();
  const bare = nextWithoutDetails(records);
  if (bare) {
    await detail(bare);
    return true;
  }
  const next = nextText(records.books, background, background.asked, bookOf(window.location.hash));
  const lock = next ? await busyLock() : null;
  setPaused(lock !== null);
  if (!next) return false;
  if (lock) await waitFor(lock, changed);
  else await prepare(next);
  return true;
}

/** Books without a search index, such as those from before there was a search. Null until they are looked up. */
let unindexed: string[] | null = null;

/** Makes one closed book searchable, once all texts are there. False when there is nothing left to do. */
async function indexNext(changed: Promise<void>): Promise<boolean> {
  const job = 'background-index';
  if (!background.isOn) return false;
  unindexed ??= await booksWithoutIndex();
  const id = unindexed[0];
  if (!id) return false;
  const lock = await busyLock();
  if (lock) {
    await waitFor(lock, changed);
    return true;
  }
  // It can have been looked up anew meanwhile.
  unindexed = unindexed?.filter((each) => each !== id) ?? null;
  if (await beginAttempt(job, id, 0)) {
    await updateSearchIndex(id);
    await endAttempt(job, id);
  }
  return true;
}

async function work(): Promise<never> {
  isWorker = true;
  // What the tab that did this before has told last.
  updateAll({ work: null, isPaused: false });
  for (;;) {
    // Set before looking, so that a change in between is not missed.
    const changed = new Promise<void>((resolve) => { wake = resolve; });
    const isMore = await step(changed).catch(async () => {
      await pause(5000);
      return true;
    });
    if (!isMore && !await indexNext(changed).catch(() => false)) await changed;
  }
}

let hasStarted = false;

/** Call once per tab. Only one tab at a time gets past the lock. */
export async function startBackgroundWork() {
  if (hasStarted) return;
  hasStarted = true;
  watchReading();
  onImportChange(() => wake());
  window.addEventListener('hashchange', () => wake());
  onAnyChange((change) => {
    if (change.kind === 'preparing') {
      if (isWorker) return;
      update({ work: change.work, isPaused: change.isPaused, failed: new Map(change.failed), asked: new Set(change.asked) });
      return;
    }
    if (change.kind === 'prepare') {
      if (change.bookId === null) return tell();
      update({ asked: new Set([...background.asked, change.bookId]) });
      setFailed(change.bookId, null);
    }
    // Somebody is typing.
    if (change.kind === 'correction-drafts' || change.kind === 'copy-removed') return;
    if (change.kind === 'details') void readSetting().catch(() => undefined);
    if (change.kind === 'library') forgetSolved();
    if (change.kind === 'library' || (change.kind === 'index' && change.bookId === null)) unindexed = null;
    if (change.kind === 'setting' || (change.kind === 'index' && change.bookId !== null)) return;
    wake();
  });
  await whenStorageIsReady();
  await readSetting().catch(() => undefined);
  update({ isRead: true });
  announce({ kind: 'prepare', bookId: null });
  await holding('reader-background', work);
}
