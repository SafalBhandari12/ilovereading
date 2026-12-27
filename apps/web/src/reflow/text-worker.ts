import { getPages } from '../storage/book-pages';
import { toStorageError } from '../storage/errors';
import type { StorageErrorCode } from '../storage/errors';
import { buildText } from './build-text';
import type { BookPages, BuiltText } from './build-text';

/** How much of a book that is still being read should be built. Pages are read in order. */
export type TextPart = { pagesRead: number; pageCount: number };
/** The pages of a stored book are read here, so they never pass through the tab. */
export type TextSource = { bookId: string } | BookPages;
export type TextRequest = { source: TextSource; part: TextPart | null };
export type TextReply = BuiltText | null | { failed: StorageErrorCode };

async function build({ source, part }: TextRequest): Promise<TextReply> {
  const pageCount = part?.pageCount;
  if ('pages' in source) return buildText({ ...source, pageCount });
  const stored = await getPages(source.bookId, part?.pagesRead);
  return buildText({ pages: stored.map(({ page }) => page), outline: stored[0]?.outline, pageCount });
}

self.addEventListener('message', ({ data }: MessageEvent<TextRequest>) => {
  void build(data)
    .catch((error: unknown): TextReply => ({ failed: toStorageError(error).code }))
    .then((reply) => self.postMessage(reply));
});
