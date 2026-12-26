import type { SourcePage } from '../document/model';
import { getPages } from '../storage/book-pages';
import { toStorageError } from '../storage/errors';
import type { StorageErrorCode } from '../storage/errors';
import { buildText } from './build-text';

/** The pages of a stored book are read here, so they never pass through the tab. */
export type TextSource = { bookId: string } | { pages: SourcePage[] };
export type TextReply = ReturnType<typeof buildText> | { failed: StorageErrorCode };

async function build(source: TextSource): Promise<TextReply> {
  const pages = 'pages' in source ? source.pages : (await getPages(source.bookId)).map(({ page }) => page);
  return buildText(pages);
}

self.addEventListener('message', ({ data }: MessageEvent<TextSource>) => {
  void build(data)
    .catch((error: unknown): TextReply => ({ failed: toStorageError(error).code }))
    .then((reply) => self.postMessage(reply));
});
