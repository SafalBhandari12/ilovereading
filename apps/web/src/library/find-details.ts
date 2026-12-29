import { abortable } from '../document/abortable';
import { beginText } from '../storage/book-pages';
import { saveFound } from '../storage/details';
import type { Found } from '../storage/details';
import { toStorageError } from '../storage/errors';
import type { StoredBook } from '../storage/library-db';
import { openStoredPdf } from '../storage/open-stored-pdf';
import { cleanAuthor, cleanTitle } from './clean-metadata';
import { firstPageCover } from './cover-image';

/** A damaged file can keep PDF.js busy without end. */
const longestMs = 30_000;

export const nothingFound: Found = { title: null, author: null, cover: null };

/** Reads the title, the author and a cover from one stored PDF. Locked and unreadable books get a plain cover. */
export async function findDetails({ id, fileId, problem }: StoredBook): Promise<void> {
  if (problem !== null) return saveFound(id, fileId, nothingFound);
  const signal = AbortSignal.timeout(longestMs);
  const opened = await openStoredPdf(id);
  try {
    const pdf = await abortable(opened.promise, signal);
    await beginText(id, opened.fileId, pdf.numPages, false);
    const metadata = await abortable(pdf.getMetadata(), signal).catch(() => null);
    const info = metadata?.info as { Title?: unknown; Author?: unknown } | undefined;
    const cover = await abortable(firstPageCover(pdf, signal), signal).catch(() => null);
    await saveFound(id, opened.fileId, {
      // Newer programs write the second kind only.
      title: cleanTitle(info?.Title) ?? cleanTitle(metadata?.metadata?.get('dc:title')),
      author: cleanAuthor(info?.Author), cover,
    });
  } catch (cause) {
    const { code } = toStorageError(cause);
    // These are answers. Anything else, such as a full disk, is worth another try at the next start.
    const isFinal = code === 'password' || code === 'unreadable-pdf' || signal.aborted;
    if (!isFinal) throw cause;
    await saveFound(id, fileId, nothingFound);
  } finally {
    opened.close();
  }
}
