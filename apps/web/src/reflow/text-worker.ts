import { getPages } from '../storage/book-pages';
import { readBuiltText, saveBuiltText } from '../storage/built-texts';
import { toStorageError } from '../storage/errors';
import type { StorageErrorCode } from '../storage/errors';
import { buildText, packText, unpackText } from './build-text';
import type { BookPages, BuiltText } from './build-text';

/** How much of a book that is still being read should be built. Pages are read in order. */
export type TextPart = { pagesRead: number; pageCount: number };
/** The pages of a stored book are read here, so they never pass through the tab. */
export type TextSource = { bookId: string } | BookPages;
export type TextRequest = { source: TextSource; part: TextPart | null };
export type TextReply = BuiltText | null | { failed: StorageErrorCode };

/** The name of this script changes with its code, and all code that builds a text is in it. Not so on the development server. */
const builder = import.meta.env.PROD ? self.location.pathname : null;
/** Shorter books are built faster than anyone notices. */
const minSavedPages = 40;

/** Null for a copy that is damaged. It is only a copy, so the text is built again. */
function unpackCopy(content: string): BuiltText | null {
  try {
    return unpackText(content);
  } catch {
    return null;
  }
}

async function buildStored(bookId: string, part: TextPart | null): Promise<{ built: BuiltText | null; save?: () => Promise<void> }> {
  const saved = builder && !part ? await readBuiltText(bookId, builder) : null;
  const copy = saved?.content ? unpackCopy(saved.content) : null;
  if (copy) return { built: copy };
  const stored = await getPages(bookId, part?.pagesRead);
  const built = buildText({ pages: stored.map(({ page }) => page), outline: stored[0]?.outline, pageCount: part?.pageCount });
  if (!built || !builder || !saved || stored.length < minSavedPages) return { built };
  return { built, save: () => saveBuiltText(bookId, builder, saved.key, packText(built)) };
}

async function answer({ source, part }: TextRequest) {
  let save: (() => Promise<void>) | undefined;
  try {
    if ('bookId' in source) {
      const { built, ...rest } = await buildStored(source.bookId, part);
      self.postMessage(built satisfies TextReply);
      save = rest.save;
    } else {
      self.postMessage(buildText({ ...source, pageCount: part?.pageCount }) satisfies TextReply);
    }
  } catch (error) {
    self.postMessage({ failed: toStorageError(error).code } satisfies TextReply);
  }
  // Without the copy the next opening only takes longer.
  await save?.().catch(() => undefined);
  self.close();
}

self.addEventListener('message', ({ data }: MessageEvent<TextRequest>) => { void answer(data); });
