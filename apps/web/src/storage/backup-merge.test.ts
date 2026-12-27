import { describe, expect, test } from 'vitest';
import { defaultState } from '../scenes/settings';
import { planMerge, planReplace } from './backup-merge';
import type { ConflictChoice, LibraryRecords } from './backup-merge';
import type { BackupBook, BackupRecords } from './backup-records';
import type { BookDetails } from './library-records';
import type { Annotation } from './reading';

const uuid = (letter: string, index = 1) => `${letter.repeat(8)}-0000-4000-8000-${String(index).padStart(12, '0')}`;
const sha = (letter: string) => letter.repeat(64);
const text = { extraction: 1, ocr: 1, nextPage: 3, savedPages: 3, failedPages: [] };
const book = (id: string, sha256: string): BackupBook => ({ id, sha256, name: 'a.pdf', size: 10, addedAt: 1, pageCount: 3, problem: null, text });
const empty: BackupRecords = {
  books: [], collections: [], tags: [], details: [], annotations: [], positions: [], sessions: [], coverage: [], corrections: [], preferences: [], assets: [],
};
const mineWith = (records: Partial<LibraryRecords>): LibraryRecords => ({ ...empty, books: [book(uuid('a'), sha('1'))], ...records });
/** The same book has another id on the other device. */
const theirsWith = (records: Partial<BackupRecords>): BackupRecords => ({ ...empty, books: [book(uuid('b'), sha('1'))], ...records });

const locator = (exact: string, left = 0.1) => ({
  revisionId: 'r', ranges: [], quote: { exact, prefix: '', suffix: '' }, source: [{ pageIndex: 0, boxes: [[left, 0.1, 0.5, 0.2] as const] }],
});
const note = (id: string, bookId: string, change: Partial<Annotation> = {}): Annotation => ({
  id, bookId, kind: 'highlight', color: 'yellow', locator: locator('words'), createdAt: 1, updatedAt: 1, ...change,
});
const details = (bookId: string, change: Partial<BookDetails> = {}): BookDetails => ({
  bookId, title: null, author: null, foundTitle: null, foundAuthor: null, coverId: null, isOwnCover: false, isFavorite: false, status: null,
  collectionIds: [], tagIds: [], lastOpenedAt: null, updatedAt: 1, ...change,
});
const choices: ConflictChoice[] = ['mine', 'theirs', 'newest'];

describe('books', () => {
  test('are the same when their files are the same', () => {
    const plan = planMerge(mineWith({}), { ...empty, books: [book(uuid('b'), sha('1')), book(uuid('c'), sha('2'))] }, 'newest');
    expect([...plan.bookIds]).toEqual([[uuid('b'), uuid('a')], [uuid('c'), uuid('c')]]);
    expect(plan.newBooks.map(({ id }) => id)).toEqual([uuid('c')]);
  });

  test('get a new id when theirs belongs to another book here', () => {
    const plan = planMerge(mineWith({}), { ...empty, books: [book(uuid('a'), sha('2'))], annotations: [note(uuid('e'), uuid('a'))] }, 'theirs');
    const [added] = plan.newBooks;
    expect(added?.id).not.toBe(uuid('a'));
    expect(plan.put.annotations[0]?.bookId).toBe(added?.id);
  });

  test('that are not in the backup bring nothing with them', () => {
    const lost = uuid('f');
    const plan = planMerge(mineWith({}), theirsWith({
      annotations: [note(uuid('e'), lost)], details: [details(lost)], preferences: [{ id: `book:${lost}`, value: 1, updatedAt: 1 }],
    }), 'theirs');
    expect(plan.put).toMatchObject({ annotations: [], details: [], preferences: [] });
  });
});

describe('notes', () => {
  test('of the same book are joined, and equal ones are not doubled', () => {
    const plan = planMerge(
      mineWith({ annotations: [note(uuid('1'), uuid('a'))] }),
      theirsWith({ annotations: [note(uuid('2'), uuid('b')), note(uuid('3'), uuid('b'), { locator: locator('other words') })] }), 'newest',
    );
    expect(plan.put.annotations).toEqual([note(uuid('3'), uuid('a'), { locator: locator('other words') })]);
    expect(plan.conflicts.notes).toBe(0);
  });

  test('two different notes on the same words both stay', () => {
    const plan = planMerge(
      mineWith({ annotations: [note(uuid('1'), uuid('a'), { note: 'one' })] }),
      theirsWith({ annotations: [note(uuid('2'), uuid('b'), { note: 'two' })] }), 'newest',
    );
    expect(plan.put.annotations.map(({ id, note: words }) => [id, words])).toEqual([[uuid('2'), 'two']]);
  });

  test('a note is added to the same highlight without one', () => {
    const plan = planMerge(
      mineWith({ annotations: [note(uuid('1'), uuid('a'))] }), theirsWith({ annotations: [note(uuid('2'), uuid('b'), { note: 'two' })] }), 'mine',
    );
    expect(plan.put.annotations).toEqual([note(uuid('1'), uuid('a'), { note: 'two' })]);
  });

  test.each(choices)('a changed note follows the choice "%s"', (choice) => {
    const older = note(uuid('1'), uuid('a'), { note: 'here', updatedAt: 5 });
    for (const theirTime of [4, 6]) {
      const other = note(uuid('1'), uuid('b'), { note: 'there', updatedAt: theirTime });
      const plan = planMerge(mineWith({ annotations: [older] }), theirsWith({ annotations: [other] }), choice);
      const isTheirs = choice === 'theirs' || (choice === 'newest' && theirTime === 6);
      expect(plan.put.annotations).toEqual(isTheirs ? [{ ...other, bookId: uuid('a') }] : []);
      expect(plan.conflicts.notes).toBe(1);
    }
  });
});

describe('details', () => {
  test.each(choices)('follow the choice "%s", and collections of both sides stay', (choice) => {
    const [mine, theirs] = [uuid('c', 1), uuid('c', 2)];
    const plan = planMerge(
      mineWith({
        details: [details(uuid('a'), { title: 'Here', collectionIds: [mine], updatedAt: 5, lastOpenedAt: 9 })],
        collections: [{ id: mine, name: 'Poetry', createdAt: 1, updatedAt: 1 }],
      }),
      theirsWith({
        details: [details(uuid('b'), { title: 'There', collectionIds: [theirs, uuid('d')], updatedAt: 4, lastOpenedAt: 3 })],
        collections: [{ id: theirs, name: ' poetry', createdAt: 1, updatedAt: 1 }, { id: uuid('d'), name: 'Travel', createdAt: 1, updatedAt: 1 }],
      }), choice,
    );
    expect(plan.put.details).toEqual([details(uuid('a'), {
      title: choice === 'theirs' ? 'There' : 'Here', collectionIds: [mine, uuid('d')], updatedAt: 5, lastOpenedAt: 9,
    })]);
    expect(plan.put.collections.map(({ name }) => name)).toEqual(['Travel']);
  });

  const cover = (id: string, bookId: string, size = 5) => ({ id, kind: 'cover' as const, bookId, type: 'image/png', size, createdAt: 1 });

  test('a cover comes with its details, and the old one goes', () => {
    const plan = planMerge(
      mineWith({ details: [details(uuid('a'), { coverId: uuid('1'), isOwnCover: true })], assets: [cover(uuid('1'), uuid('a'))] }),
      theirsWith({ details: [details(uuid('b'), { coverId: uuid('2'), isOwnCover: true, updatedAt: 9, changedAt: { cover: 9 } })], assets: [cover(uuid('2'), uuid('b'))] }), 'newest',
    );
    expect(plan.put.details[0]).toMatchObject({ coverId: uuid('2'), isOwnCover: true });
    expect(plan.putAssets).toEqual([{ ...cover(uuid('2'), uuid('a')), from: uuid('2') }]);
    expect(plan.deleteAssets).toEqual([uuid('1')]);
    expect(plan.conflicts.details).toBe(1);
  });

  test('a cover that the backup names but lacks changes nothing', () => {
    const mine = details(uuid('a'), { coverId: uuid('1'), isOwnCover: true });
    const plan = planMerge(
      mineWith({ details: [mine], assets: [cover(uuid('1'), uuid('a'))] }),
      theirsWith({ details: [details(uuid('b'), { coverId: uuid('2'), isOwnCover: true, updatedAt: 1 })] }), 'theirs',
    );
    expect(plan).toMatchObject({ put: { details: [] }, putAssets: [], deleteAssets: [] });
  });
});

test('a tag with a name that exists here is the same tag, also when its key lies', () => {
  const plan = planMerge(
    mineWith({ tags: [{ id: uuid('1'), name: 'War', key: 'war', createdAt: 1 }] }),
    theirsWith({
      tags: [{ id: uuid('2'), name: 'WAR ', key: 'peace', createdAt: 1 }, { id: uuid('3'), name: 'Sea', key: 'war', createdAt: 1 }],
      details: [details(uuid('b'), { tagIds: [uuid('2'), uuid('3'), uuid('9')] })],
    }), 'theirs',
  );
  expect(plan.put.tags).toEqual([{ id: uuid('3'), name: 'Sea', key: 'sea', createdAt: 1 }]);
  expect(plan.put.details[0]?.tagIds).toEqual([uuid('1'), uuid('3')]);
});

test('pages read on both sides count together', () => {
  const coverage = (bookId: string, pages: [number, number][]) => ({ bookId, pages, pageCount: 9, updatedAt: 1 });
  const plan = planMerge(mineWith({ coverage: [coverage(uuid('a'), [[0, 3]])] }), theirsWith({ coverage: [coverage(uuid('b'), [[2, 5], [7, 8]])] }), 'mine');
  expect(plan.put.coverage).toEqual([coverage(uuid('a'), [[0, 5], [7, 8]])]);
});

describe('settings', () => {
  test('of a book move to its id here', () => {
    const plan = planMerge(mineWith({}), theirsWith({
      preferences: [{ id: `book:${uuid('b')}`, value: { size: 2 }, updatedAt: 1 }, { id: `book:${uuid('b')}:note:new`, value: [], updatedAt: 1 }],
    }), 'newest');
    expect(plan.put.preferences.map(({ id }) => id)).toEqual([`book:${uuid('a')}`, `book:${uuid('a')}:note:new`]);
  });

  test('own pictures of both sides stay, whoever wins', () => {
    const file = (id: string) => ({ id, kind: 'picture' as const, name: 'P', width: 1, height: 1, color: '#000000' });
    const scene = (id: string, volume: number) => ({ ...defaultState, mix: { ...defaultState.mix, picture: `own:${id}` as const, volume }, files: [file(id)] });
    const plan = planMerge(
      mineWith({ preferences: [{ id: 'scene', value: scene(uuid('1'), 10), updatedAt: 1 }] }),
      theirsWith({
        preferences: [{ id: 'scene', value: scene(uuid('2'), 20), updatedAt: 2 }],
        assets: [uuid('2'), uuid('3')].map((id) => ({ id, kind: 'scene', type: 'image/png', size: 5, createdAt: 1 })),
      }), 'newest',
    );
    expect(plan.put.preferences[0]?.value).toMatchObject({ mix: { picture: `own:${uuid('2')}`, volume: 20 }, files: [file(uuid('1')), file(uuid('2'))] });
    // Nothing uses the third file.
    expect(plan.putAssets.map(({ id }) => id)).toEqual([uuid('2')]);
  });
});

describe('settings that both sides have', () => {
  const setting = (id: string, value: unknown, updatedAt: number) => ({ id, value, updatedAt });
  const joined = (mine: unknown, theirs: unknown, choice: ConflictChoice, id = 'reader-settings') => {
    const plan = planMerge(mineWith({ preferences: [setting(id, mine, 1)] }), theirsWith({ preferences: [setting(id.replace(uuid('a'), uuid('b')), theirs, 2)] }), choice);
    return { value: plan.put.preferences[0]?.value ?? mine, count: plan.conflicts.settings, plan };
  };

  test.each(choices)('are joined field by field with "%s", so that one that was never changed here comes along', (choice) => {
    const wins = choice === 'mine' ? 1 : 2;
    expect(joined({ size: 1, font: 'a' }, { size: 2, width: 9 }, choice)).toMatchObject({ value: { size: wins, font: 'a', width: 9 }, count: 1 });
    expect(joined({ font: 'a' }, { width: 9 }, choice)).toMatchObject({ value: { font: 'a', width: 9 }, count: 0 });
    expect(joined({ settings: { size: 1 } }, { settings: null }, choice, `book:${uuid('a')}`)).toMatchObject({ value: { settings: { size: 1 } }, count: 0 });
  });

  test.each(choices)('a scene that nobody chose never replaces a chosen one with "%s"', (choice) => {
    const chosen = { ...defaultState, mix: { ...defaultState.mix, picture: 'rain' as const } };
    expect(joined(chosen, defaultState, choice, 'scenes')).toMatchObject({ value: { mix: { picture: 'rain' } }, count: 0 });
    expect(joined(defaultState, chosen, choice, 'scenes')).toMatchObject({ value: { mix: { picture: 'rain' } }, count: 0 });
  });

  test('says how many own scenes have no room', () => {
    const presets = (letter: string, count: number) => ({
      ...defaultState, presets: Array.from({ length: count }, (_, index) => ({ id: uuid(letter, index + 1), name: `${letter} ${index}`, mix: defaultState.mix })),
    });
    const { value, plan } = joined(presets('c', 20), presets('d', 10), 'theirs', 'scenes');
    expect((value as typeof defaultState).presets).toHaveLength(24);
    expect(plan.leftOut).toBe(6);
  });

  test.each(choices)('unfinished notes on different words all stay with "%s"', (choice) => {
    const draft = (exact: string, note: string, at: number) => ({ quote: exact, note, at });
    const id = `book:${uuid('a')}:note:new`;
    expect(joined([draft('one', 'here', 1)], [draft('two', 'there', 2)], choice, id).value).toHaveLength(2);
    const { value, plan } = joined([draft('one', 'here', 1)], [draft('one', 'there', 2)], choice, id);
    expect(value).toEqual([choice === 'mine' ? draft('one', 'here', 1) : draft('one', 'there', 2)]);
    expect(plan.conflicts.notes).toBe(1);
  });

  test.each(choices)('unfinished corrections of different passages all stay with "%s"', (choice) => {
    const draft = (exact: string, text: string, at: number) => ({ locator: { quote: { prefix: '', exact, suffix: '' }, source: [{ pageIndex: 0, boxes: [] }], ranges: [] }, text, base: exact, at });
    const id = `book:${uuid('a')}:correction:drafts`;
    expect(joined([draft('one', 'here', 1)], [draft('two', 'there', 2)], choice, id).value).toEqual([draft('two', 'there', 2), draft('one', 'here', 1)]);
    const { value } = joined([draft('one', 'here', 1)], [draft('one', 'there', 2)], choice, id);
    expect(value).toEqual([choice === 'mine' ? draft('one', 'here', 1) : draft('one', 'there', 2)]);
  });

  test('how far the tour is stays as it is here', () => {
    expect(joined({ step: 1 }, { step: 5 }, 'theirs', 'onboarding')).toMatchObject({ value: { step: 1 }, count: 0 });
  });
});

test('an unfinished note follows its highlight to the id here', () => {
  const plan = planMerge(
    mineWith({ annotations: [note(uuid('1'), uuid('a'))] }),
    theirsWith({ annotations: [note(uuid('2'), uuid('b'))], preferences: [{ id: `book:${uuid('b')}:note:${uuid('2')}`, value: { note: 'x' }, updatedAt: 1 }] }), 'newest',
  );
  expect(plan.put.preferences.map(({ id }) => id)).toEqual([`book:${uuid('a')}:note:${uuid('1')}`]);
});

test.each(choices)('a correction that was moved is a conflict with "%s"', (choice) => {
  const correction = (bookId: string, words: string, updatedAt: number) => ({ id: uuid('6'), bookId, locator: locator(words), text: 'v', history: [], createdAt: 1, updatedAt });
  const plan = planMerge(mineWith({ corrections: [correction(uuid('a'), 'one', 1)] }), theirsWith({ corrections: [correction(uuid('b'), 'two', 2)] }), choice);
  expect(plan.conflicts.corrections).toBe(1);
  expect(plan.put.corrections).toEqual(choice === 'mine' ? [] : [correction(uuid('a'), 'two', 2)]);
});

test('advice that was answered on either side stays answered, whichever place is kept', () => {
  const at = (word: string, updatedAt: number, isSeen = false) => ({ bookId: uuid('a'), mode: 'text' as const, locator: locator(word), updatedAt, ...(isSeen && { adviceSeen: true as const }) });
  const merged = (own: ReturnType<typeof at>, other: ReturnType<typeof at>) => (
    planMerge(mineWith({ positions: [own] }), theirsWith({ positions: [{ ...other, bookId: uuid('b') }] }), 'newest').put.positions
  );
  expect(merged(at('w', 1, true), at('v', 2))).toEqual([at('v', 2, true)]);
  expect(merged(at('w', 2), at('v', 1, true))).toEqual([at('w', 2, true)]);
  expect(merged(at('w', 2), at('w', 1, true))).toEqual([at('w', 2, true)]);
  expect(merged(at('w', 2, true), at('v', 1, true))).toEqual([]);
  expect(merged(at('w', 2), at('v', 1))).toEqual([]);
});

test('merging the same backup twice changes nothing the second time', () => {
  const theirs = theirsWith({
    annotations: [note(uuid('1'), uuid('b'), { note: 'x' })], details: [details(uuid('b'), { title: 'T' })],
    positions: [{ bookId: uuid('b'), mode: 'text', locator: locator('w'), updatedAt: 1 }],
    sessions: [{ id: uuid('5'), bookId: uuid('b'), startedAt: 1, endedAt: 2, activeMs: 1, localDate: '2026-01-01', timeZone: 'UTC' }],
    corrections: [{ id: uuid('6'), bookId: uuid('b'), locator: locator('w'), text: 'v', history: [], createdAt: 1, updatedAt: 1 }],
  });
  const first = planMerge(mineWith({}), theirs, 'theirs');
  const second = planMerge(mineWith({ ...first.put }), theirs, 'theirs');
  expect(Object.values(second.put).flat()).toEqual([]);
  expect(Object.values(second.conflicts)).toEqual([0, 0, 0, 0, 0, 0]);
});

test('replacing keeps every record as it is', () => {
  const theirs = theirsWith({
    annotations: [note(uuid('1'), uuid('b')), note(uuid('2'), uuid('b'))], details: [details(uuid('b'), { title: 'T' })],
    preferences: [{ id: 'reader', value: { a: [1] }, updatedAt: 1 }],
  });
  const plan = planReplace(theirs);
  expect(plan.put).toMatchObject({ annotations: theirs.annotations, details: theirs.details, preferences: theirs.preferences });
  expect(plan.newBooks).toEqual(theirs.books);
});
