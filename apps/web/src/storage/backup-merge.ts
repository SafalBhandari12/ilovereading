import type { Locator } from '../document/model';
import { mergeIntervals } from '../progress/pages';
import { defaultMix, repairState } from '../scenes/settings';
import type { SceneState } from '../scenes/settings';
import { isOwnFinding } from './backup-library';
import { nameKey } from './collections';
import { newId } from './logical-id';
import type { BackupAsset, BackupBook, BackupRecords } from './backup-records';
import { noDetails } from './details';
import type { BookDetails, Collection, Correction, OwnField, Preference, ReadingCoverage, ReadingSession, Tag } from './library-records';
import type { Annotation, ReadingPosition } from './reading';

/** Which side wins where this device and the backup say different things about the same thing. */
export type ConflictChoice = 'mine' | 'theirs' | 'newest';

/** The part of the library that a merge looks at. Assets are described, not held. */
export type LibraryRecords = Omit<BackupRecords, 'books'> & { books: Pick<BackupBook, 'id' | 'sha256'>[] };

/** How many things of each kind the reader chose differently on both sides. */
export type Conflicts = { notes: number; details: number; positions: number; corrections: number; groups: number; settings: number };

export type MergePlan = {
  /** What a book of the backup is called here. */
  bookIds: Map<string, string>;
  /** Books that this device does not have yet, with their id here. */
  newBooks: BackupBook[];
  put: Omit<BackupRecords, 'books' | 'assets'>;
  /** Files to take from the backup. `from` is the id there. */
  putAssets: (BackupAsset & { from: string })[];
  deleteAssets: string[];
  added: { annotations: number; sessions: number; corrections: number; collections: number; tags: number };
  conflicts: Conflicts;
  /** The name of every conflict, the same as long as nobody changes it here. `replaced` are those where the backup wins. */
  differences: string[];
  replaced: string[];
  /** Presets, pictures and sounds of the backup that the app has no room for. */
  leftOut: number;
};

const nothingHere: LibraryRecords = {
  books: [], collections: [], tags: [], details: [], annotations: [], positions: [], sessions: [], coverage: [], corrections: [], preferences: [], assets: [],
};

/** Compares plain data. The order of fields does not count. */
export function isSame(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null || Array.isArray(a) !== Array.isArray(b)) return false;
  const names = Object.keys(a);
  return names.length === Object.keys(b).length
    && names.every((name) => Object.hasOwn(b, name) && isSame((a as Record<string, unknown>)[name], (b as Record<string, unknown>)[name]));
}

const byKey = <T>(items: readonly T[], key: (item: T) => string) => new Map(items.map((item) => [key(item), item]));
const without = <T extends object>(item: T, ...names: (keyof T)[]) => Object.fromEntries(Object.entries(item).filter(([name]) => !names.includes(name as keyof T)));
const union = (a: readonly string[], b: readonly string[]) => [...new Set([...a, ...b])];
const later = (a: number | null, b: number | null) => (a === null || b === null ? a ?? b : Math.max(a, b));

/** The same words at the same spot of the same page, whatever the text around them is split into. */
const placeOf = (kind: string, bookId: string, { source, quote }: Locator) => JSON.stringify([kind, bookId, source, quote.exact]);

/** Settings of a book have its id in their own id. */
const bookSetting = /^book:([0-9a-f-]{36})(:.*)?$/;

const isSceneState = (value: unknown): value is SceneState => (
  typeof value === 'object' && value !== null && 'mix' in value && 'files' in value && Array.isArray(value.files) && 'presets' in value && Array.isArray(value.presets)
);

type Takes = (mineAt: number, theirsAt: number) => boolean;
/** Notes a conflict. `part` tells the fields of one record apart. `own` is what the reader has here, so that another value is another conflict. */
type Differ = (kind: keyof Conflicts, record: string, part: string, own: unknown, isReplaced: boolean) => void;

/**
 * One field that only the reader chooses. `at` is when they did, and undefined when no record says it. It
 * was at `latest` or before then.
 */
type Choice = { isSet: boolean; at: number | undefined; latest: number };

function isNewer(mine: Choice, theirs: Choice) {
  if (theirs.at !== undefined && theirs.at > (mine.at ?? mine.latest)) return true;
  if (mine.at !== undefined && mine.at >= (theirs.at ?? theirs.latest)) return false;
  // Nobody knows the order. What is here stays, unless there is nothing.
  return !mine.isSet;
}

/** For a field that differs. What nobody chose never takes the place of a choice, whatever the reader wants for conflicts. */
function compare(mine: Choice, theirs: Choice, choice: ConflictChoice): { isTheirs: boolean; isConflict: boolean } {
  const isChosen = ({ isSet, at }: Choice) => isSet || at !== undefined;
  if (!isChosen(mine) || !isChosen(theirs)) return { isTheirs: isChosen(theirs), isConflict: false };
  return { isTheirs: choice === 'theirs' || (choice === 'newest' && isNewer(mine, theirs)), isConflict: true };
}

/**
 * Works out what a restore writes, without writing anything. The backup is untrusted, so ids that mean
 * something else on this device are replaced, and everything about books it does not contain is left out.
 */
export function planMerge(mine: LibraryRecords, theirs: BackupRecords, choice: ConflictChoice): MergePlan {
  const takes: Takes = (mineAt, theirsAt) => choice === 'theirs' || (choice === 'newest' && theirsAt > mineAt);
  const found = new Map<string, { kind: keyof Conflicts; record: string; isReplaced: boolean }>();
  const differ: Differ = (kind, record, part, own, isReplaced) => { found.set(JSON.stringify([kind, record, part, own]), { kind, record, isReplaced }); };

  const { bookIds, newBooks } = matchBooks(mine.books, theirs.books);
  /** Leaves out what belongs to no book, and gives the rest the book's id on this device. */
  const ofBooks = <T extends { bookId: string }>(records: readonly T[]) => records.flatMap((record) => {
    const bookId = bookIds.get(record.bookId);
    return bookId === undefined ? [] : [{ ...record, bookId }];
  });

  const collections = matchGroups<Collection>(mine.collections, theirs.collections, (a, b) => takes(a.updatedAt, b.updatedAt), differ);
  const tags = matchGroups<Tag>(mine.tags, theirs.tags.map((tag) => ({ ...tag, key: nameKey(tag.name) })), (a, b) => takes(a.updatedAt ?? 0, b.updatedAt ?? 0), differ);

  const annotations = mergeAnnotations(mine.annotations, ofBooks(theirs.annotations), choice, differ);
  const { put: preferences, leftOut } = mergePreferences(mine.preferences, theirs.preferences, { bookIds, annotationIds: annotations.ids, takes, differ });
  const corrections = mergeCorrections(mine.corrections, ofBooks(theirs.corrections), takes, differ);
  const sessions = mergeSessions(mine.sessions, ofBooks(theirs.sessions));

  const covers = new Map(ofBooks(theirs.assets.flatMap((asset) => (asset.kind === 'cover' && asset.bookId ? [{ ...asset, bookId: asset.bookId }] : []))).map((asset) => [asset.id, asset]));
  const knownAssets = byKey(mine.assets, ({ id }) => id);
  const putAssets: MergePlan['putAssets'] = [];
  const deleteAssets: string[] = [];
  const takeCover = (id: string) => {
    const cover = covers.get(id);
    if (!cover) return null;
    const known = knownAssets.get(cover.id);
    if (known?.bookId === cover.bookId && known.size === cover.size) return cover.id;
    const here = known ? newId() : cover.id;
    putAssets.push({ ...cover, id: here, from: cover.id });
    return here;
  };
  const details = mergeDetails(mine.details, ofBooks(theirs.details), {
    choice, differ, hasCover: (id) => covers.has(id), takeCover, dropCover: (id) => deleteAssets.push(id),
    collectionIds: (ids) => ids.flatMap((id) => collections.ids.get(id) ?? []),
    tagIds: (ids) => ids.flatMap((id) => tags.ids.get(id) ?? []),
  });

  // Whatever setting names a picture or sound of the reader needs its file.
  const settings = JSON.stringify(preferences.map(({ value }) => value));
  for (const asset of theirs.assets) {
    if (asset.kind === 'scene' && !knownAssets.has(asset.id) && settings.includes(asset.id)) putAssets.push({ ...without(asset, 'bookId') as BackupAsset, from: asset.id });
  }

  const positions = mergePositions(mine.positions, ofBooks(theirs.positions), takes, differ);
  const count = (wanted: keyof Conflicts) => new Set([...found.values()].filter(({ kind }) => kind === wanted).map(({ record }) => record)).size;
  return {
    bookIds, newBooks, putAssets, deleteAssets, leftOut,
    conflicts: {
      notes: count('notes'), details: count('details'), positions: count('positions'), corrections: count('corrections'), groups: count('groups'), settings: count('settings'),
    },
    differences: [...found.keys()], replaced: [...found].filter(([, { isReplaced }]) => isReplaced).map(([name]) => name),
    put: {
      collections: collections.put, tags: tags.put, details, annotations: annotations.put, sessions: sessions.put, corrections: corrections.put, preferences, positions,
      coverage: mergeCoverage(mine.coverage, ofBooks(theirs.coverage)),
    },
    added: {
      annotations: annotations.added, corrections: corrections.added, sessions: sessions.added,
      collections: collections.added, tags: tags.added,
    },
  };
}

/** What a restore writes when nothing of the old library stays. */
export const planReplace = (theirs: BackupRecords) => planMerge(nothingHere, theirs, 'theirs');

function matchBooks(mine: LibraryRecords['books'], theirs: readonly BackupBook[]) {
  const bySha = byKey(mine, ({ sha256 }) => sha256);
  const taken = new Set(mine.map(({ id }) => id));
  const bookIds = new Map<string, string>();
  const newBooks: BackupBook[] = [];
  for (const book of theirs) {
    const same = bySha.get(book.sha256);
    const id = same?.id ?? (taken.has(book.id) ? newId() : book.id);
    bookIds.set(book.id, id);
    if (!same) newBooks.push({ ...book, id });
  }
  return { bookIds, newBooks };
}

/** Collections and tags are the same when they have the same id or the same name. */
function matchGroups<T extends Collection | Tag>(mine: readonly T[], theirs: readonly T[], takes: (mine: T, theirs: T) => boolean, differ: Differ) {
  const groups = byKey(mine, ({ id }) => id);
  const names = new Map(mine.map((group) => [nameKey(group.name), group.id]));
  const ids = new Map<string, string>();
  const put = new Map<string, T>();
  let added = 0;
  for (const group of theirs) {
    const key = nameKey(group.name);
    const known = groups.get(group.id);
    const namesake = names.get(key);
    ids.set(group.id, known?.id ?? namesake ?? group.id);
    // A name that another group has here cannot be taken over.
    const isPossible = namesake === undefined || (known !== undefined && namesake === known.id);
    const isTheirs = isPossible && (!known || takes(known, group));
    if (known && known.name !== group.name) differ('groups', known.id, '', known.name, isTheirs);
    if (!isTheirs || known?.name === group.name) continue;
    if (known) names.delete(nameKey(known.name));
    else added += 1;
    names.set(key, group.id);
    put.set(group.id, known ? { ...group, createdAt: known.createdAt } : group);
  }
  return { ids, put: [...put.values()], added };
}

type DetailsRules = {
  choice: ConflictChoice;
  differ: Differ;
  /** Whether the backup has the file of this cover. */
  hasCover: (id: string) => boolean;
  /** Takes a cover from the backup and returns its id here. */
  takeCover: (id: string) => string | null;
  dropCover: (id: string) => void;
  collectionIds: (ids: readonly string[]) => string[];
  tagIds: (ids: readonly string[]) => string[];
};

/** Whether a field was set by the reader. What the app found out by itself is in other fields. */
const isSet: Record<OwnField, (details: BookDetails) => boolean> = {
  title: ({ title }) => title !== null, author: ({ author }) => author !== null, isFavorite: ({ isFavorite }) => isFavorite, status: ({ status }) => status !== null,
  cover: ({ isOwnCover }) => isOwnCover,
};
const choiceOf = (details: BookDetails, field: OwnField): Choice => ({ isSet: isSet[field](details), at: details.changedAt?.[field], latest: details.updatedAt });

function mergeDetails(mine: readonly BookDetails[], theirs: readonly BookDetails[], rules: DetailsRules): BookDetails[] {
  const known = byKey(mine, ({ bookId }) => bookId);
  return theirs.flatMap((record) => {
    const other = { ...record, collectionIds: rules.collectionIds(record.collectionIds), tagIds: rules.tagIds(record.tagIds) };
    const own = known.get(other.bookId) ?? noDetails(other.bookId);
    const changedAt: NonNullable<BookDetails['changedAt']> = {};
    /** The side whose value stays. */
    const winner = (field: OwnField, isSame: boolean, theirChoice = choiceOf(other, field)) => {
      const { isTheirs, isConflict } = isSame ? { isTheirs: false, isConflict: false } : compare(choiceOf(own, field), theirChoice, rules.choice);
      if (isConflict) rules.differ('details', own.bookId, field, field === 'cover' ? own.coverId : own[field], isTheirs);
      const at = isSame ? later(own.changedAt?.[field] ?? null, theirChoice.at ?? null) : (isTheirs ? theirChoice : choiceOf(own, field)).at;
      if (at !== null && at !== undefined) changedAt[field] = at;
      return isTheirs ? other : own;
    };

    // A picture that the backup names but does not have is no choice.
    const isLost = other.coverId !== null && !rules.hasCover(other.coverId);
    const hasSameCover = own.isOwnCover === other.isOwnCover && (!own.isOwnCover || own.coverId === other.coverId);
    const takesCover = winner('cover', hasSameCover, isLost ? { isSet: false, at: undefined, latest: 0 } : choiceOf(other, 'cover')) === other;
    // The first page of the PDF is the same on both sides, so any picture of it is as good.
    const usesTheirs = takesCover || (!own.isOwnCover && !other.isOwnCover && own.coverId === null && !isLost);
    const coverId = usesTheirs ? other.coverId && rules.takeCover(other.coverId) : own.coverId;
    if (own.coverId && coverId !== own.coverId) rules.dropCover(own.coverId);
    const isOwnCover = (usesTheirs ? other : own).isOwnCover;
    // What the file says about itself was found here, or is taken from the backup if nobody has looked yet.
    const found = own.foundIn === undefined ? other : own;
    const foundIn = coverId === null && !isOwnCover && (takesCover || isLost) ? null : found.foundIn;

    const joined: BookDetails = {
      ...own,
      title: winner('title', own.title === other.title).title,
      author: winner('author', own.author === other.author).author,
      isFavorite: winner('isFavorite', own.isFavorite === other.isFavorite).isFavorite,
      status: winner('status', own.status === other.status).status,
      foundTitle: found.foundTitle, foundAuthor: found.foundAuthor, ...(foundIn !== undefined && { foundIn }),
      coverId, isOwnCover,
      // Being in a collection says nothing against another one, so both sides stay.
      collectionIds: union(own.collectionIds, other.collectionIds),
      tagIds: union(own.tagIds, other.tagIds),
      lastOpenedAt: later(own.lastOpenedAt, other.lastOpenedAt),
    };
    if (Object.keys(changedAt).length > 0) joined.changedAt = changedAt;
    return known.has(own.bookId) && isSame(joined, own) ? [] : [{ ...joined, updatedAt: Math.max(own.updatedAt, other.updatedAt) }];
  });
}

function mergeAnnotations(mine: readonly Annotation[], theirs: readonly Annotation[], choice: ConflictChoice, differ: Differ) {
  const byId = byKey(mine, ({ id }) => id);
  const byPlace = new Map<string, Annotation[]>();
  for (const annotation of mine) {
    const place = placeOf(annotation.kind, annotation.bookId, annotation.locator);
    byPlace.set(place, [...byPlace.get(place) ?? [], annotation]);
  }
  const ids = new Map<string, string>();
  const put: Annotation[] = [];
  let added = 0;
  for (const other of theirs) {
    const sameId = byId.get(other.id);
    // Two different notes on the same words are two notes. A copy without a note adds nothing to one that has it.
    const own = sameId?.bookId === other.bookId ? sameId : byPlace.get(placeOf(other.kind, other.bookId, other.locator))
      ?.find(({ note }) => !note || !other.note || note === other.note);
    if (!own) {
      const id = sameId ? newId() : other.id;
      ids.set(other.id, id);
      put.push({ ...other, id });
      added += 1;
      continue;
    }
    ids.set(other.id, own.id);
    // Only the reader writes notes, so without a time of its own a field that is set is as old as the record.
    const choiceIn = (annotation: Annotation, field: 'color' | 'note'): Choice => {
      const isSet = Boolean(annotation[field]);
      return { isSet, at: annotation.changedAt?.[field] ?? (isSet ? annotation.updatedAt : undefined), latest: annotation.updatedAt };
    };
    const winner = (field: 'color' | 'note') => {
      if (own[field] === other[field]) return null;
      const { isTheirs, isConflict } = compare(choiceIn(own, field), choiceIn(other, field), choice);
      if (isConflict) differ('notes', own.id, field, own[field], isTheirs);
      return isTheirs ? other : own;
    };
    const winners = { color: winner('color'), note: winner('note') };
    const sides = Object.values(winners);
    if (!sides.includes(other)) continue;
    const { id, createdAt, locator } = own;
    if (!sides.includes(own)) {
      put.push({ ...other, id, createdAt, locator });
      continue;
    }
    const [color, note] = [(winners.color ?? own).color, (winners.note ?? own).note];
    const [colorAt, noteAt] = [choiceIn(winners.color ?? own, 'color').at, choiceIn(winners.note ?? own, 'note').at];
    put.push({
      id, bookId: own.bookId, kind: own.kind, locator, ...(color && { color }), ...(note && { note }), createdAt, updatedAt: Math.max(own.updatedAt, other.updatedAt),
      changedAt: { ...(colorAt !== undefined && { color: colorAt }), ...(noteAt !== undefined && { note: noteAt }) },
    });
  }
  return { ids, put, added };
}

function mergeCorrections(mine: readonly Correction[], theirs: readonly Correction[], takes: Takes, differ: Differ) {
  const byId = byKey(mine, ({ id }) => id);
  const place = ({ bookId, locator }: Correction) => placeOf('correction', bookId, locator);
  const byPlace = byKey(mine, place);
  const put: Correction[] = [];
  let added = 0;
  for (const other of theirs) {
    const sameId = byId.get(other.id);
    const own = sameId?.bookId === other.bookId ? sameId : byPlace.get(place(other));
    if (!own) {
      put.push(sameId ? { ...other, id: newId() } : other);
      added += 1;
    } else if (own.text !== other.text || place(own) !== place(other)) {
      const isTheirs = takes(own.updatedAt, other.updatedAt);
      differ('corrections', own.id, '', [own.text, place(own)], isTheirs);
      if (isTheirs) put.push({ ...other, id: own.id });
    }
  }
  return { put, added };
}

function mergePositions(mine: readonly ReadingPosition[], theirs: readonly ReadingPosition[], takes: Takes, differ: Differ) {
  const known = byKey(mine, ({ bookId }) => bookId);
  return theirs.flatMap((other): ReadingPosition[] => {
    const own = known.get(other.bookId);
    if (!own) return [other];
    const isSame = own.mode === other.mode && placeOf('', '', own.locator) === placeOf('', '', other.locator);
    const isTheirs = !isSame && takes(own.updatedAt, other.updatedAt);
    // Reading on is no decision, so the place itself is not part of the name.
    if (!isSame) differ('positions', own.bookId, '', null, isTheirs);
    const kept = isTheirs ? other : own;
    // Advice that was answered once is not given again, whichever place is kept.
    const isSeen = own.adviceSeen || other.adviceSeen;
    if (kept === own && own.adviceSeen === isSeen) return [];
    return [isSeen ? { ...kept, adviceSeen: true } : kept];
  });
}

function mergeSessions(mine: readonly ReadingSession[], theirs: readonly ReadingSession[]) {
  const byId = byKey(mine, ({ id }) => id);
  const put: ReadingSession[] = [];
  let added = 0;
  for (const other of theirs) {
    const own = byId.get(other.id);
    if (!own) added += 1;
    if (own && own.bookId !== other.bookId) put.push({ ...other, id: newId() });
    // A session only ever grows, so the longer one knows more.
    else if (!own || other.activeMs > own.activeMs) put.push(other);
  }
  return { put, added };
}

function mergeCoverage(mine: readonly ReadingCoverage[], theirs: readonly ReadingCoverage[]) {
  const known = byKey(mine, ({ bookId }) => bookId);
  return theirs.flatMap((other) => {
    const own = known.get(other.bookId);
    if (!own) return [other];
    const joined: ReadingCoverage = {
      ...other, ...own, pages: mergeIntervals([...own.pages, ...other.pages]), updatedAt: Math.max(own.updatedAt, other.updatedAt),
    };
    return isSame(joined.pages, own.pages) && isSame(joined.chapters, own.chapters) ? [] : [joined];
  });
}

type Unfinished = { at: number; quote?: unknown; locator?: Partial<Locator> };
/** Notes and corrections that were typed and not saved, one for each passage. */
const isUnfinishedList = (value: unknown): value is Unfinished[] => (
  Array.isArray(value) && value.length > 0 && value.every((entry) => typeof entry === 'object' && entry !== null && typeof entry.at === 'number')
);
const passageOf = ({ quote, locator }: Unfinished) => JSON.stringify([quote, locator?.source, locator?.quote?.exact]);

const isPlain = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

type PreferenceRules = { bookIds: ReadonlyMap<string, string>; annotationIds: ReadonlyMap<string, string>; takes: Takes; differ: Differ };

function mergePreferences(mine: readonly Preference[], theirs: readonly Preference[], { bookIds, annotationIds, takes, differ }: PreferenceRules) {
  const known = byKey(mine, ({ id }) => id);
  let leftOut = 0;

  const joinUnfinished = (id: string, own: readonly Unfinished[], other: readonly Unfinished[]) => {
    const joined = byKey(own, passageOf);
    for (const entry of other) {
      const passage = passageOf(entry);
      const here = joined.get(passage);
      const isTheirs = !here || takes(here.at, entry.at);
      if (here && !isSame({ ...here, at: 0 }, { ...entry, at: 0 })) differ('notes', `${id} ${passage}`, 'unfinished', { ...here, at: 0 }, isTheirs);
      if (isTheirs) joined.set(passage, entry);
    }
    return [...joined.values()].sort((a, b) => b.at - a.at);
  };

  /** Settings hold what the reader changed. A field that one side lacks was not chosen there, so the other one stays. */
  const joinFields = (id: string, path: string, own: unknown, other: unknown, isTheirs: boolean): unknown => {
    if (other === undefined || other === null || isSame(own, other)) return own;
    if (own === undefined || own === null) return other;
    if (isPlain(own) && isPlain(other)) {
      return Object.fromEntries(union(Object.keys(own), Object.keys(other)).map((name) => [name, joinFields(id, `${path}/${name}`, own[name], other[name], isTheirs)]));
    }
    differ('settings', id, path, own, isTheirs);
    return isTheirs ? other : own;
  };

  /** Own pictures, sounds and presets of both sides stay, as far as the app has room for them. */
  const joinScenes = (id: string, own: SceneState, other: SceneState, isTheirs: boolean): SceneState => {
    const join = <T extends { id: string }>(part: string, a: readonly T[], b: readonly T[]) => {
      const others = byKey(b, (item) => item.id);
      const kept = a.map((item) => {
        const namesake = others.get(item.id);
        others.delete(item.id);
        if (!namesake || isSame(item, namesake)) return item;
        differ('settings', id, `${part}/${item.id}`, item, isTheirs);
        return isTheirs ? namesake : item;
      });
      return [...kept, ...others.values()];
    };
    const files = join('files', own.files, other.files);
    const presets = join('presets', own.presets, other.presets);
    const hasMix = ({ mix }: SceneState) => !isSame(mix, defaultMix);
    const isMixConflict = hasMix(own) && hasMix(other) && !isSame(own.mix, other.mix);
    if (isMixConflict) differ('settings', id, 'mix', own.mix, isTheirs);
    const mix = hasMix(other) && (isTheirs || !hasMix(own)) ? other.mix : own.mix;
    const flags = ({ muted, still, playsHidden }: SceneState) => ({ muted, still, playsHidden });
    const joined = repairState({ ...own, ...joinFields(id, 'flags', flags(own), flags(other), isTheirs) as object, mix, files, presets });
    leftOut += files.length - joined.files.length + presets.length - joined.presets.length;
    return joined;
  };

  const put = theirs.flatMap((other): Preference[] => {
    const [, bookId, rest = ''] = bookSetting.exec(other.id) ?? [];
    const here = bookId === undefined ? undefined : bookIds.get(bookId);
    if (bookId !== undefined && here === undefined) return [];
    // An unfinished note has the id of its highlight in its own id.
    const id = here === undefined ? other.id : `book:${here}${rest.replace(/^(:note:)(.+)$/, (_, start: string, note: string) => start + (annotationIds.get(note) ?? note))}`;
    const own = known.get(id);
    if (isOwnFinding(id)) {
      const value = Array.isArray(other.value) ? other.value.map((note) => annotationIds.get(note) ?? note) : other.value;
      return own ? [] : [{ ...other, id, value }];
    }
    if (!own) return [{ ...other, id }];
    if (isSame(own.value, other.value)) return [];
    const isTheirs = takes(own.updatedAt, other.updatedAt);
    const value = isUnfinishedList(own.value) && isUnfinishedList(other.value) ? joinUnfinished(id, own.value, other.value)
      : isSceneState(own.value) && isSceneState(other.value) ? joinScenes(id, own.value, other.value, isTheirs)
        : joinFields(id, '', own.value, other.value, isTheirs);
    return isSame(value, own.value) ? [] : [{ id, value, updatedAt: Math.max(own.updatedAt, other.updatedAt) }];
  });
  return { put, leftOut };
}
