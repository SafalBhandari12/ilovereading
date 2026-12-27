import { announce } from './changes';
import { StorageError } from './errors';
import { result } from './idb';
import { writeLibrary } from './library-db';
import type { BookDetails, Collection, Tag } from './library-records';
import { newId } from './logical-id';
import { cleanLine, updateDetails } from './details';

/** Collections and tags are both named groups of books. They differ in where they are kept. */
export type GroupKind = 'collection' | 'tag';
export type Group = Collection | Tag;

const storeOf = { collection: 'collections', tag: 'tags' } as const;
const fieldOf = { collection: 'collectionIds', tag: 'tagIds' } as const;

const maxNameLength = 60;

/** One spelling for names that people would call the same. */
export const nameKey = (name: string) => name.normalize('NFKC').toLocaleLowerCase('en').replace(/\s+/g, ' ').trim();

function cleanName(name: string) {
  const clean = [...cleanLine(name) ?? ''].slice(0, maxNameLength).join('').trim();
  if (!clean) throw new StorageError('no-name');
  return clean;
}

async function findByName(transaction: IDBTransaction, kind: GroupKind, name: string): Promise<Group | undefined> {
  const groups = await result<Group[]>(transaction.objectStore(storeOf[kind]).getAll());
  return groups.find((group) => nameKey(group.name) === nameKey(name));
}

function newGroup(kind: GroupKind, name: string): Group {
  const now = Date.now();
  return kind === 'tag'
    ? { id: newId(), name, key: nameKey(name), createdAt: now }
    : { id: newId(), name, createdAt: now, updatedAt: now };
}

/** Makes a group, or finds the one that already has this name. */
export async function addGroup(kind: GroupKind, name: string): Promise<Group> {
  const clean = cleanName(name);
  const group = await writeLibrary([storeOf[kind]], async (transaction) => {
    const existing = await findByName(transaction, kind, clean);
    if (existing) return existing;
    const added = newGroup(kind, clean);
    transaction.objectStore(storeOf[kind]).add(added);
    return added;
  });
  announce({ kind: 'details' });
  return group;
}

export async function renameGroup(kind: GroupKind, id: string, name: string): Promise<void> {
  const clean = cleanName(name);
  await writeLibrary([storeOf[kind]], async (transaction) => {
    const store = transaction.objectStore(storeOf[kind]);
    const group = await result<Group | undefined>(store.get(id));
    if (!group) throw new StorageError('group-gone');
    const other = await findByName(transaction, kind, clean);
    if (other && other.id !== id) throw new StorageError('name-taken');
    store.put({ ...group, name: clean, ...('key' in group && { key: nameKey(clean) }), updatedAt: Date.now() });
  });
  announce({ kind: 'details' });
}

/** Removes a group and every mention of it. The books stay. */
export async function deleteGroup(kind: GroupKind, id: string): Promise<void> {
  const field = fieldOf[kind];
  await writeLibrary([storeOf[kind], 'details'], async (transaction) => {
    transaction.objectStore(storeOf[kind]).delete(id);
    const details = transaction.objectStore('details');
    for (const record of await result<BookDetails[]>(details.getAll())) {
      if (record[field].includes(id)) details.put({ ...record, [field]: record[field].filter((other) => other !== id), updatedAt: Date.now() });
    }
  });
  announce({ kind: 'details' });
}

/** Puts books into a group or takes them out, all of them or none. Books deleted meanwhile are left out. */
export async function setInGroup(kind: GroupKind, id: string, bookIds: readonly string[], isIn: boolean): Promise<void> {
  const field = fieldOf[kind];
  await writeLibrary(['books', 'details', storeOf[kind]], async (transaction) => {
    if (await result(transaction.objectStore(storeOf[kind]).count(id)) === 0) throw new StorageError('group-gone');
    for (const bookId of bookIds) {
      if (await result(transaction.objectStore('books').count(bookId)) === 0) continue;
      await updateDetails(transaction, bookId, (details) => {
        const others = details[field].filter((other) => other !== id);
        return { [field]: isIn ? [...others, id] : others };
      });
    }
  });
  announce({ kind: 'details' });
}
