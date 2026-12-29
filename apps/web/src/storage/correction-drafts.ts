import type { Locator } from '../document/model';
import { announce } from './changes';
import { isSamePassage } from './corrections';
import { result } from './idb';
import { libraryDatabase, writeLibrary } from './library-db';
import { correctionDraftPreference as draftsId } from './library-records';
import { assertStored } from './reading';

/** What was typed into a correction and not saved yet. `base` is the wording that the reader began with. */
export type CorrectionDraft = { locator: Locator; text: string; base: string; at: number };

/** More unfinished corrections than this in one book push out the oldest. */
const maxUnfinished = 20;

const isDraft = (value: unknown): value is CorrectionDraft => (
  typeof value === 'object' && value !== null && 'text' in value && typeof value.text === 'string' && 'base' in value && typeof value.base === 'string'
  && 'locator' in value && typeof value.locator === 'object' && value.locator !== null
);
const listOf = (value: unknown) => (Array.isArray(value) ? value.filter(isDraft) : []);

/** Of one book, newest first. */
export async function getCorrectionDrafts(bookId: string): Promise<CorrectionDraft[]> {
  const store = (await libraryDatabase()).transaction('preferences').objectStore('preferences');
  return listOf((await result<{ value: unknown } | undefined>(store.get(draftsId(bookId))))?.value);
}

/** Without the draft for one passage, and with a new one for it if there is any. */
export const withDraft = (drafts: readonly CorrectionDraft[], locator: Locator, draft: CorrectionDraft | null) => (
  [...(draft ? [draft] : []), ...drafts.filter((other) => !isSamePassage(other.locator, locator))].slice(0, maxUnfinished)
);

/** Replaces the draft for a passage. Null removes it. */
export async function saveCorrectionDraft(bookId: string, locator: Locator, draft: CorrectionDraft | null) {
  await writeLibrary(['books', 'preferences'], async (transaction) => {
    if (draft) await assertStored(transaction, bookId);
    const store = transaction.objectStore('preferences');
    const id = draftsId(bookId);
    const value = withDraft(listOf((await result<{ value: unknown } | undefined>(store.get(id)))?.value), locator, draft);
    if (value.length > 0) store.put({ id, value, updatedAt: Date.now() });
    else store.delete(id);
  });
  announce({ kind: 'correction-drafts', bookId });
}
