import type { Locator } from '../document/model';
import { announce } from './changes';
import { StorageError } from './errors';
import { result } from './idb';
import { libraryDatabase, writeLibrary } from './library-db';
import type { Correction } from './library-records';
import { assertStored } from './reading';

/** Earlier wordings that are kept for undo. */
export const maxHistory = 50;

export async function getCorrections(bookId: string): Promise<Correction[]> {
  const store = (await libraryDatabase()).transaction('corrections').objectStore('corrections');
  const corrections = await result<Correction[]>(store.index('bookId').getAll(bookId));
  return corrections.sort((a, b) => a.createdAt - b.createdAt);
}

/** The time of the last change always goes up, so that a copy of the text can tell that it is older. */
const laterThan = (before: number) => Math.max(Date.now(), before + 1);

function reworded(correction: Correction, text: string): Correction {
  if (correction.text === text) return correction;
  const updatedAt = laterThan(correction.updatedAt);
  return { ...correction, text, history: [...correction.history, { text: correction.text, at: correction.updatedAt }].slice(-maxHistory), updatedAt };
}

export const isSamePassage = (a: Locator, b: Locator) => (
  a.quote.exact === b.quote.exact && JSON.stringify(a.source) === JSON.stringify(b.source)
);

/** Saves a wording for a passage. If another tab was faster with the same passage, its wording goes into the history. */
export async function addCorrection(bookId: string, locator: Locator, text: string): Promise<Correction> {
  const saved = await writeLibrary(['books', 'corrections'], async (transaction) => {
    await assertStored(transaction, bookId);
    const store = transaction.objectStore('corrections');
    const existing = (await result<Correction[]>(store.index('bookId').getAll(bookId))).find((other) => isSamePassage(other.locator, locator));
    const now = Date.now();
    const correction = existing ? reworded(existing, text) : { id: crypto.randomUUID(), bookId, locator, text, history: [], createdAt: now, updatedAt: now };
    store.put(correction);
    return correction;
  });
  announce({ kind: 'corrections', bookId });
  return saved;
}

async function change(id: string, next: (correction: Correction) => Correction): Promise<Correction> {
  const changed = await writeLibrary(['corrections'], async (transaction) => {
    const store = transaction.objectStore('corrections');
    const saved = await result<Correction | undefined>(store.get(id));
    if (!saved) throw new StorageError('note-gone');
    const correction = next(saved);
    store.put(correction);
    return correction;
  });
  announce({ kind: 'corrections', bookId: changed.bookId });
  return changed;
}

export const changeCorrection = (id: string, text: string) => change(id, (correction) => reworded(correction, text));

/** Goes back to the wording before this one. Without one nothing changes. */
export const undoCorrection = (id: string) => change(id, (correction) => {
  const last = correction.history.at(-1);
  return last ? { ...correction, text: last.text, history: correction.history.slice(0, -1), updatedAt: laterThan(correction.updatedAt) } : correction;
});

/** The reader chose to use a wording for the passage that is there now. */
export const moveCorrection = (id: string, locator: Locator) => change(id, (correction) => (
  { ...correction, locator, updatedAt: laterThan(correction.updatedAt) }
));

/** Shows the extracted text again. */
export async function deleteCorrection({ id, bookId }: Pick<Correction, 'id' | 'bookId'>) {
  await writeLibrary(['corrections'], (transaction) => { transaction.objectStore('corrections').delete(id); });
  announce({ kind: 'corrections', bookId });
}
