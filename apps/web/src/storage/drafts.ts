import { announce } from './changes';
import { result } from './idb';
import { libraryDatabase, writeLibrary } from './library-db';
import type { FeedbackDraft } from './library-records';

/** There is one unsent message at a time. */
const draftId = 'feedback';

export type DraftContent = Pick<FeedbackDraft, 'kind' | 'text' | 'diagnostics'>;

const isDraft = (value: unknown): value is FeedbackDraft => (
  typeof value === 'object' && value !== null && 'text' in value && typeof value.text === 'string'
);

const contentOf = (saved: unknown): DraftContent | null => (isDraft(saved) ? {
  text: saved.text,
  diagnostics: typeof saved.diagnostics === 'string' ? saved.diagnostics : null,
  ...(typeof saved.kind === 'string' ? { kind: saved.kind } : {}),
} : null);

/** Drafts are the same when they say the same, whichever tab has written them. */
export const isSameDraft = (a: DraftContent | null, b: DraftContent | null) => (
  a === b || (a !== null && b !== null && a.kind === b.kind && a.text === b.text && a.diagnostics === b.diagnostics)
);

/** Null when there is none. */
export async function getFeedbackDraft(): Promise<DraftContent | null> {
  return contentOf(await result<unknown>((await libraryDatabase()).transaction('drafts').objectStore('drafts').get(draftId)));
}

/**
 * Stores the draft, or deletes it when `content` is null. Resolves when that is really done. `seen` is what the
 * caller knows of the stored draft. When another tab has changed it since, nothing is written, and the answer
 * has the draft as it is `stored`.
 */
export async function saveFeedbackDraft(content: DraftContent | null, seen: DraftContent | null): Promise<{ isDone: boolean; stored: DraftContent | null }> {
  const answer = await writeLibrary(['drafts'], async (transaction) => {
    const store = transaction.objectStore('drafts');
    const old: unknown = await result<unknown>(store.get(draftId));
    const stored = contentOf(old);
    if (!isSameDraft(stored, seen) && !isSameDraft(stored, content)) return { isDone: false, stored };
    const now = Date.now();
    if (content) store.put({ ...content, id: draftId, createdAt: isDraft(old) ? old.createdAt : now, updatedAt: now } satisfies FeedbackDraft);
    else store.delete(draftId);
    return { isDone: true, stored: content };
  });
  if (answer.isDone) announce({ kind: 'feedback-draft' });
  return answer;
}
