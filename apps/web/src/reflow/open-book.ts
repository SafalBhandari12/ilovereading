import type { PDFDocumentProxy } from 'pdfjs-dist';
import { readOutline } from '../document/chapters';
import { StorageError } from '../storage/errors';
import type { BookText, BuiltText } from './build-text';
import { sourcePageSize } from './source-render';
import type { TextPart, TextReply, TextRequest, TextSource } from './text-worker';

export type { BookText } from './build-text';
export type OpenBook = BookText & { pdf: PDFDocumentProxy };

/** A thousand pages take seconds, in which this tab could not even turn a page. The worker ends by itself after it has kept a copy. */
function buildApart(request: TextRequest, signal: AbortSignal): Promise<BuiltText | null> {
  signal.throwIfAborted();
  const worker = new Worker(new URL('./text-worker.ts', import.meta.url), { type: 'module' });
  let cancel: () => void = () => undefined;
  return new Promise<BuiltText | null>((resolve, reject) => {
    worker.onmessage = ({ data }: MessageEvent<TextReply>) => {
      if (data && 'failed' in data) reject(new StorageError(data.failed));
      else resolve(data);
    };
    worker.onerror = (event) => {
      event.preventDefault();
      worker.terminate();
      reject(new StorageError('io', { cause: event.message }));
    };
    cancel = () => {
      worker.terminate();
      reject(new StorageError('cancelled'));
    };
    signal.addEventListener('abort', cancel, { once: true });
    worker.postMessage(request);
  }).finally(() => signal.removeEventListener('abort', cancel));
}

/** Builds the text of a book from its pages, or of its first pages while the others are read. Null when those hold nothing to read yet. */
export async function openText(source: TextSource, pdf: PDFDocumentProxy, signal: AbortSignal, part: TextPart | null = null): Promise<BookText | null> {
  // A book in memory has no first page in the storage that keeps the table of contents.
  const whole = 'bookId' in source ? source : { ...source, outline: await readOutline(pdf, signal) };
  const built = await buildApart({ source: whole, part }, signal);
  if (!built) return null;
  const { text, unmeasured } = built;
  if (unmeasured.length === 0) return text;
  const pageSizes = new Map(text.facts.pageSizes);
  for (const pageIndex of unmeasured) {
    // A page that cannot be measured still gets a placeholder and its original-page action.
    const size = await sourcePageSize(pdf, pageIndex).catch(() => undefined);
    if (size) pageSizes.set(pageIndex, size);
  }
  return { ...text, facts: { ...text.facts, pageSizes } };
}
