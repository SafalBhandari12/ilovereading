import { beforeEach, expect, it, vi } from 'vitest';
import { parseQuery } from './query';
import type { SearchReply, SearchRequest } from './search-worker';
import { buildWordIndex } from './word-index';

const readIndexParts = vi.hoisted(() => vi.fn<(bookId: string) => Promise<unknown[]>>());
const books = Array.from({ length: 6 }, (_, index) => ({
  state: 'searchable', key: 'key', book: { id: `book-${index}`, name: `Book ${index}`, text: { failedPages: [] } },
}));
vi.mock('../storage/search-records', () => ({ readIndexParts, readIndexStates: async () => books, readIndexState: async () => null }));

let ask: (request: SearchRequest) => void;
let replies: SearchReply[] = [];

/** Each book has the word lists of a very long one, as far as the worker can see. */
function words() {
  const index = buildWordIndex(['nothing to see']);
  Object.defineProperty(index.places, 'byteLength', { value: 30_000_000 });
  return { index, chunkStarts: [0], chapters: [] };
}

const search = (id: number, text: string) => ask({ kind: 'library', id, query: parseQuery(text), books: 10, hits: 3, first: [] });

beforeEach(async () => {
  vi.resetModules();
  replies = [];
  readIndexParts.mockReset().mockImplementation(async () => [words()]);
  vi.stubGlobal('self', {
    addEventListener: (_: string, listener: (event: { data: SearchRequest }) => void) => { ask = (data) => listener({ data }); },
    postMessage: (reply: SearchReply) => replies.push(reply),
  });
  await import('./search-worker');
  return () => { vi.unstubAllGlobals(); vi.restoreAllMocks(); };
});

it('keeps the word lists that fit into memory, also when not all of them do', async () => {
  search(1, 'zebra');
  await vi.waitFor(() => expect(replies).toHaveLength(1), 5000);
  expect(readIndexParts).toHaveBeenCalledTimes(6);
  search(2, 'zebra');
  await vi.waitFor(() => expect(replies).toHaveLength(2), 5000);
  // Three of them fit.
  expect(readIndexParts.mock.calls.slice(6).map(([bookId]) => bookId)).toEqual(['book-3', 'book-4', 'book-5']);
});

it('gives up a search for a newer one, also when all of it comes from memory', async () => {
  let now = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => (now += 20));
  search(1, 'zeb');
  // As a message from the page, it arrives as soon as the worker makes a pause.
  setTimeout(() => search(2, 'zebra'));
  await vi.waitFor(() => expect(replies.map(({ id }) => id)).toContain(2), 5000);
  expect(replies.map(({ id }) => id)).toEqual([2]);
});
