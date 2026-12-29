import type { ReflowDocument } from '../document/model';
import { passageOf } from './passages';
import type { Query } from './query';
import type { BookHits, Hit, LibraryHits, SearchReply, SearchRequest } from './search-worker';

type Reply = SearchReply | null;

let worker: Worker | null = null;
let count = 0;
const waiting = new Map<number, { kind: SearchRequest['kind']; reply: (reply: Reply) => void }>();
let loadedDocument: ReflowDocument | null = null;

/** The worker stopped or could not read the index. */
export class SearchFailed extends Error {}

function giveUp() {
  // The next question starts a new worker.
  worker?.terminate();
  worker = null;
  loadedDocument = null;
  const asked = [...waiting];
  waiting.clear();
  for (const [id, { reply }] of asked) reply({ id, failed: true });
}

/** Kept for the whole visit, because it holds the word lists of the books. */
function getWorker() {
  if (worker) return worker;
  worker = new Worker(new URL('./search-worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = ({ data }: MessageEvent<SearchReply>) => {
    waiting.get(data.id)?.reply(data);
    waiting.delete(data.id);
  };
  worker.onerror = (event) => {
    event.preventDefault();
    giveUp();
  };
  return worker;
}

async function ask(request: Exclude<SearchRequest, { kind: 'load' }>): Promise<Reply> {
  const { id, kind } = request;
  for (const [other, asked] of waiting) {
    if (asked.kind !== kind) continue;
    waiting.delete(other);
    asked.reply(null);
  }
  const reply = await new Promise<Reply>((resolve) => {
    waiting.set(id, { kind, reply: resolve });
    getWorker().postMessage(request);
  });
  if (reply && 'failed' in reply) throw new SearchFailed('The search stopped.');
  return reply;
}

const nextId = () => (count += 1);

/** Searches a book that is open, also one that is not stored. Null when a newer question has overtaken this one. */
export async function searchDocument(document: ReflowDocument, query: Query, limit: number): Promise<{ total: number; hits: Hit[] } | null> {
  if (loadedDocument !== document) {
    getWorker().postMessage({ kind: 'load', passages: document.blocks.map(passageOf) } satisfies SearchRequest);
    loadedDocument = document;
  }
  const reply = await ask({ kind: 'document', id: nextId(), query, limit });
  return reply && 'document' in reply ? reply.document : null;
}

/**
 * Searches all stored books. `books` says how many of them get their first `hits` matches, all others only a number.
 * The books of `first` come before all others and keep their order.
 */
export async function searchLibrary(query: Query, books: number, hits: number, first: readonly string[] = []): Promise<LibraryHits | null> {
  const reply = await ask({ kind: 'library', id: nextId(), query, books, hits, first });
  return reply && 'library' in reply ? reply.library : null;
}

/** Searches the stored index of one book. `missing` when it has none. */
export async function searchStoredBook(bookId: string, query: Query, limit: number): Promise<BookHits | 'missing' | null> {
  const reply = await ask({ kind: 'book', id: nextId(), query, bookId, limit });
  if (!reply || !('book' in reply)) return null;
  return reply.book ?? 'missing';
}
