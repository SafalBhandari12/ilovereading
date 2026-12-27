import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { holdingsOf } from './backup-library';
import type { LibraryCopy } from './backup-library';
import { getReminder, postponeReminder, readBackupDue, setReminder } from './backup-history';
import { planMerge } from './backup-merge';
import type { ConflictChoice, LibraryRecords } from './backup-merge';
import type { BackupRecords } from './backup-records';
import { addGroup, renameGroup, setInGroup } from './collections';
import { changeDetails, forgetOwnCover, markOpened, saveFound, setOwnCover } from './details';
import type { BookDetails } from './library-records';
import { addAnnotation, changeAnnotation } from './reading';

// What a merge does with records that the app itself has written, on two devices that have the same PDF.

type Stores = Record<string, Map<string, Record<string, unknown>>>;
const device = vi.hoisted(() => ({ stores: {} as Stores }));

// Requests answer at once here. Everything else is the code of the app.
vi.mock('./idb', () => ({ result: async (value: unknown) => value, lazyDatabase: () => undefined, write: undefined, committed: undefined }));
vi.mock('./library-db', () => {
  const objectStore = (name: string) => {
    const records = device.stores[name] ??= new Map();
    const put = (record: Record<string, unknown>) => { records.set(String(record.id ?? record.bookId), structuredClone(record)); };
    return {
      get: (id: string) => structuredClone(records.get(id)), getAll: () => structuredClone([...records.values()]), count: (id: string) => (records.has(id) ? 1 : 0),
      put, add: put, delete: (id: string) => { records.delete(id); },
    };
  };
  const transaction = { objectStore };
  return { libraryDatabase: async () => ({ transaction: () => transaction }), writeLibrary: async (_: string[], change: (given: typeof transaction) => unknown) => change(transaction) };
});

const bookId = '11111111-0000-4000-8000-000000000001';
const otherId = '22222222-0000-4000-8000-000000000002';
const dayMs = 24 * 60 * 60 * 1000;
const choices: ConflictChoice[] = ['mine', 'theirs', 'newest'];

/** Begins to write on a device that has only the book. Every device is used one after the other. */
function useDevice(id = bookId): Stores {
  device.stores = { books: new Map([[id, { id, sha256: 'f'.repeat(64), name: 'a.pdf', size: 1, addedAt: Date.now(), pageCount: 1, problem: null }]]) };
  return device.stores;
}
const later = (ms = dayMs) => vi.setSystemTime(Date.now() + ms);

const kinds = ['books', 'collections', 'tags', 'details', 'annotations', 'positions', 'sessions', 'coverage', 'corrections', 'preferences', 'assets'] as const;
const copyOf = (stores: Stores) => {
  const copy = Object.fromEntries(kinds.map((kind) => [kind, [...stores[kind]?.values() ?? []]])) as unknown as Record<(typeof kinds)[number], Record<string, unknown>[]>;
  return { ...copy, assets: copy.assets.map(({ bytes, ...asset }) => ({ ...asset, size: (bytes as ArrayBuffer).byteLength })) };
};
const merge = (mine: Stores, theirs: Stores, choice: ConflictChoice) => planMerge(copyOf(mine) as unknown as LibraryRecords, copyOf(theirs) as unknown as BackupRecords, choice);
/** The details that this device has after a merge. */
const merged = (mine: Stores, theirs: Stores, choice: ConflictChoice) => {
  const plan = merge(mine, theirs, choice);
  return { plan, details: plan.put.details[0] ?? mine.details?.get(bookId) as unknown as BookDetails };
};
const picture = (text = 'png') => new Blob([text], { type: 'image/png' });
/** What the app does by itself with every book. */
async function onlyTheApp(id: string) {
  await saveFound(id, 'file', { title: 'Found', author: 'Found author', cover: picture() });
  await markOpened(id);
}

beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(2026, 0, 1)); });
afterEach(() => { vi.useRealTimers(); });

const own = { title: 'My own title', author: 'My author', isFavorite: true, status: 'finished' } as const;

describe.each(choices)('with the choice "%s"', (choice) => {
  test('what the app finds later never beats what the reader set, in both directions', async () => {
    const set = useDevice();
    await onlyTheApp(bookId);
    await changeDetails(bookId, own);
    await setOwnCover(bookId, picture('mine'));
    const cover = (set.details!.get(bookId) as unknown as BookDetails).coverId;
    later();
    const untouched = useDevice(otherId);
    await onlyTheApp(otherId);

    const here = merged(set, untouched, choice);
    expect(here.details).toMatchObject({ ...own, isOwnCover: true, coverId: cover });
    expect(here.plan.conflicts.details).toBe(0);
    expect(here.plan.deleteAssets).toEqual([]);

    // The other way round: the reader's changes are in the older backup.
    const fresh = useDevice(bookId);
    await onlyTheApp(bookId);
    const there = merged(fresh, { ...set }, choice);
    expect(there.details).toMatchObject({ ...own, isOwnCover: true });
    expect(there.plan.putAssets.map(({ from }) => from)).toEqual([cover]);
    expect(there.plan.conflicts.details).toBe(0);
  });

  test('two real changes are a conflict, also when the app wrote after them', async () => {
    const mine = useDevice();
    await changeDetails(bookId, { title: 'Older' });
    later();
    const theirs = useDevice();
    await changeDetails(bookId, { title: 'Newer' });
    later();
    // Opening the older one makes its record the newest, and not its title.
    device.stores = mine;
    await markOpened(bookId);
    const result = merged(mine, theirs, choice);
    expect(result.details.title).toBe(choice === 'mine' ? 'Older' : 'Newer');
    expect(result.plan.conflicts.details).toBe(1);
  });

  test('each field has its own time', async () => {
    const mine = useDevice();
    await changeDetails(bookId, { title: 'Title 1', author: 'Author 1' });
    later();
    const theirs = useDevice();
    await changeDetails(bookId, { title: 'Title 2', author: 'Author 2' });
    later();
    device.stores = mine;
    await changeDetails(bookId, { title: 'Title 3', author: 'Author 1' });
    const { details } = merged(mine, theirs, choice);
    expect([details.title, details.author]).toEqual({ mine: ['Title 3', 'Author 1'], theirs: ['Title 2', 'Author 2'], newest: ['Title 3', 'Author 2'] }[choice]);
  });

  test('what the reader emptied on purpose counts as a change', async () => {
    const theirs = useDevice();
    await changeDetails(bookId, { title: 'Old', isFavorite: true });
    await setOwnCover(bookId, picture());
    const mine = structuredClone(theirs);
    later();
    device.stores = theirs;
    await changeDetails(bookId, { title: '', isFavorite: false });
    await forgetOwnCover(bookId);
    const { details } = merged(mine, theirs, choice);
    expect(details).toMatchObject(choice === 'mine' ? { title: 'Old', isFavorite: true, isOwnCover: true } : { title: null, isFavorite: false, isOwnCover: false });
    // The same from the other side.
    const back = merged(theirs, mine, choice).details;
    expect(back).toMatchObject(choice === 'theirs' ? { title: 'Old', isFavorite: true, isOwnCover: true } : { title: null, isFavorite: false, isOwnCover: false });
  });

  test('a library from before these times loses nothing', async () => {
    const withoutTimes = (stores: Stores) => {
      for (const record of stores.details!.values()) delete record.changedAt;
      return stores;
    };
    const set = useDevice();
    await changeDetails(bookId, own);
    later();
    const untouched = useDevice();
    await onlyTheApp(bookId);
    expect(merged(withoutTimes(set), withoutTimes(untouched), choice).details).toMatchObject(own);
    expect(merged(untouched, set, choice).details).toMatchObject(own);

    // Both sides have a title and nobody knows which is newer: what is here stays, unless the reader wants the other one.
    const other = useDevice();
    await changeDetails(bookId, { title: 'Another title' });
    const { plan, details } = merged(set, withoutTimes(other), choice);
    expect(details.title).toBe(choice === 'theirs' ? 'Another title' : own.title);
    expect(plan.conflicts.details).toBe(1);
  });

  test('colour and note of a highlight are compared one by one', async () => {
    const theirs = useDevice();
    const locator = { revisionId: 'r', ranges: [], quote: { exact: 'words', prefix: '', suffix: '' }, source: [] };
    const { id } = await addAnnotation(bookId, { kind: 'highlight', locator, color: 'yellow', note: 'First' });
    const mine = structuredClone(theirs);
    later();
    device.stores = mine;
    await changeAnnotation(id, { note: 'Changed here' });
    later();
    device.stores = theirs;
    await changeAnnotation(id, { color: 'blue' });
    const plan = merge(mine, theirs, choice);
    const kept = plan.put.annotations[0] ?? mine.annotations!.get(id);
    expect([kept?.color, kept?.note]).toEqual({ mine: ['yellow', 'Changed here'], theirs: ['blue', 'First'], newest: ['blue', 'Changed here'] }[choice]);
    expect(plan.conflicts.notes).toBe(1);
  });

  test('another name of a collection or tag is counted, and its books stay in it', async () => {
    const theirs = useDevice();
    const [collection, tag] = [await addGroup('collection', 'Poems'), await addGroup('tag', 'Later')];
    await setInGroup('collection', collection.id, [bookId], true);
    const mine = structuredClone(theirs);
    later();
    await renameGroup('collection', collection.id, 'Poetry');
    await renameGroup('tag', tag.id, 'Soon');
    const plan = merge(mine, theirs, choice);
    expect([...plan.put.collections, ...plan.put.tags].map(({ name }) => name)).toEqual(choice === 'mine' ? [] : ['Poetry', 'Soon']);
    expect(plan.conflicts.groups).toBe(2);
    expect(merged(mine, theirs, choice).details.collectionIds).toEqual([collection.id]);
  });

  test('"Not now" never beats the number of days that the reader chose', async () => {
    const theirs = useDevice();
    await setReminder(7);
    later();
    const mine = useDevice();
    await postponeReminder(1);
    const plan = merge(mine, theirs, choice);
    device.stores = { ...mine, preferences: new Map([...mine.preferences!, ...plan.put.preferences.map((record) => [record.id, record] as const)]) };
    expect((await getReminder()).days).toBe(7);
  });
});

test('a conflict has another name once the reader changed the value here', async () => {
  const theirs = useDevice();
  await changeDetails(bookId, { title: 'There' });
  const mine = useDevice();
  await changeDetails(bookId, { title: 'Here' });
  const seen = merge(mine, theirs, 'newest').differences;
  await markOpened(bookId);
  await saveFound(bookId, 'file', { title: 'Found', author: null, cover: null });
  expect(merge(mine, theirs, 'theirs').replaced).toEqual(seen);
  await changeDetails(bookId, { title: 'Here, but better' });
  expect(merge(mine, theirs, 'theirs').replaced).not.toEqual(seen);
});

describe('what a library holds of its reader', () => {
  const holdings = (stores: Stores) => holdingsOf(copyOf(stores) as unknown as LibraryCopy);
  const withoutBooks = () => { const stores = useDevice(); stores.books!.clear(); return stores; };

  test('is nothing in a new one, also after the tour', () => {
    const stores = withoutBooks();
    stores.preferences = new Map([['onboarding', { id: 'onboarding', value: { step: 2 }, updatedAt: 1 }]]);
    expect(holdings(stores)).toMatchObject({ isEmpty: true, hasSettings: false });
  });

  test('is something with only a collection, a tag, a setting or an own picture', async () => {
    withoutBooks();
    await addGroup('collection', 'Poems');
    expect(holdings(device.stores)).toMatchObject({ isEmpty: false, collections: 1 });
    withoutBooks();
    await addGroup('tag', 'Later');
    expect(holdings(device.stores)).toMatchObject({ isEmpty: false, tags: 1 });
    withoutBooks();
    await setReminder(7);
    expect(holdings(device.stores)).toMatchObject({ isEmpty: false, hasSettings: true });
    const stores = withoutBooks();
    stores.assets = new Map([['a', { id: 'a', kind: 'scene', bytes: new ArrayBuffer(1) }]]);
    expect(holdings(stores)).toMatchObject({ isEmpty: false, files: 1 });
  });

  test('has another mark after every change of the reader, and the same one after the work of the app', async () => {
    const stores = useDevice();
    const marks = [holdings(stores).mark];
    await onlyTheApp(bookId);
    expect(holdings(stores).mark).toBe(marks[0]);
    const collection = await addGroup('collection', 'Poems');
    const steps = [
      () => changeDetails(bookId, { title: 'Mine' }), () => setOwnCover(bookId, picture()), () => setInGroup('collection', collection.id, [bookId], true),
      () => renameGroup('collection', collection.id, 'Poetry'), () => setReminder(7),
      () => addAnnotation(bookId, { kind: 'highlight', locator: { revisionId: 'r', ranges: [], quote: { exact: 'a', prefix: '', suffix: '' }, source: [] } }),
      () => { stores.books!.set(otherId, { id: otherId }); },
    ];
    for (const step of steps) {
      later();
      await step();
      const { mark } = holdings(stores);
      expect(marks).not.toContain(mark);
      marks.push(mark);
    }
  });
});

test('old books from a backup do not ask for a backup on the day they come back', async () => {
  const stores = useDevice();
  later(100 * dayMs);
  expect(await readBackupDue()).toEqual({ days: 100, hasBackup: false });
  stores.preferences = new Map([['backup-since', { id: 'backup-since', value: Date.now(), updatedAt: Date.now() }]]);
  expect(await readBackupDue()).toBeNull();
  later(30 * dayMs);
  expect(await readBackupDue()).toEqual({ days: 30, hasBackup: false });
});
