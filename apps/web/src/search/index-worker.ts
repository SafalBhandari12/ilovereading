import { applyCorrections } from '../corrections/apply-corrections';
import { findChapters } from '../document/chapters';
import { reconstruct } from '../document/reconstruct';
import { getPages } from '../storage/book-pages';
import { toStorageError } from '../storage/errors';
import type { StorageErrorCode } from '../storage/errors';
import { holding } from '../storage/locks';
import { needsIndex, readCorrections, readIndexState, saveIndex, sourceKey } from '../storage/search-records';
import { toStoredParts } from './passages';

export type IndexReply = { done: true } | { failed: StorageErrorCode };

async function build(bookId: string): Promise<IndexReply> {
  await holding(`reader-search-${bookId}`, async () => {
    // Another tab may have done it while this one waited.
    const state = await readIndexState(bookId);
    if (!state || !needsIndex(state)) return;
    const [corrections, pages] = await Promise.all([readCorrections(bookId), getPages(bookId)]);
    const { document } = applyCorrections(reconstruct(pages.map(({ page }) => page)), corrections);
    await saveIndex(bookId, sourceKey(state.book, corrections), toStoredParts(document, findChapters(document, pages[0]?.outline)));
  });
  return { done: true };
}

self.addEventListener('message', ({ data }: MessageEvent<string>) => {
  void build(data)
    .catch((error: unknown): IndexReply => ({ failed: toStorageError(error).code }))
    .then((reply) => self.postMessage(reply));
});
