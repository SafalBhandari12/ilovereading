import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { ReflowDocument } from '../document/model';
import { StorageError } from '../storage/errors';
import type { BookFacts } from './book-facts';
import { sourcePageSize } from './source-render';
import type { TextReply, TextSource } from './text-worker';

export type BookText = { document: ReflowDocument; facts: BookFacts };
export type OpenBook = BookText & { pdf: PDFDocumentProxy };

/** A thousand pages take seconds, in which this tab could not even turn a page. */
function buildApart(source: TextSource, signal: AbortSignal): Promise<Extract<TextReply, { text: BookText }>> {
  signal.throwIfAborted();
  const worker = new Worker(new URL('./text-worker.ts', import.meta.url), { type: 'module' });
  let cancel: () => void = () => undefined;
  return new Promise<Extract<TextReply, { text: BookText }>>((resolve, reject) => {
    worker.onmessage = ({ data }: MessageEvent<TextReply>) => {
      if ('failed' in data) reject(new StorageError(data.failed));
      else resolve(data);
    };
    worker.onerror = (event) => {
      event.preventDefault();
      reject(new StorageError('io', { cause: event.message }));
    };
    cancel = () => reject(new StorageError('cancelled'));
    signal.addEventListener('abort', cancel, { once: true });
    worker.postMessage(source);
  }).finally(() => {
    signal.removeEventListener('abort', cancel);
    worker.terminate();
  });
}

/** Builds the book from its pages. Nothing of this is stored, so a better reconstruction shows at the next opening. */
export async function openText(source: TextSource, pdf: PDFDocumentProxy, signal: AbortSignal): Promise<BookText> {
  const { text, unmeasured } = await buildApart(source, signal);
  if (unmeasured.length === 0) return text;
  const pageSizes = new Map(text.facts.pageSizes);
  for (const pageIndex of unmeasured) {
    // A page that cannot be measured still gets a placeholder and its original-page action.
    const size = await sourcePageSize(pdf, pageIndex).catch(() => undefined);
    if (size) pageSizes.set(pageIndex, size);
  }
  return { ...text, facts: { ...text.facts, pageSizes } };
}
