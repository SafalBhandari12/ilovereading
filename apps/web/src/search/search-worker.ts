import type { StoredBook } from '../storage/library-db';
import { readIndexParts, readIndexState, readIndexStates } from '../storage/search-records';
import { excerptsOf } from './excerpt';
import type { Excerpt } from './excerpt';
import { passageOf, placeOf, toDocument } from './passages';
import type { Place, StoredPassages, StoredWords } from './passages';
import type { Query } from './query';
import { buildWordIndex, findMatches } from './word-index';
import type { Match, WordIndex } from './word-index';

/** A match in a document that the asking side has. */
export type Hit = Excerpt & { passage: number };
export type StoredHit = Excerpt & Place;

export type BookHits = { bookId: string; total: number; hits: StoredHit[] };
export type NotSearched = { bookId: string; name: string; reason: 'unprepared' | 'unindexed' };
export type LibraryHits = {
  /** Books with at least one match: those of `first`, then those with the most. Only the first `books` of them have hits. */
  books: BookHits[];
  names: Map<string, string>;
  total: number;
  searched: number;
  notSearched: NotSearched[];
  /** Books of which some pages could not be read. */
  incomplete: { bookId: string; name: string; pages: number }[];
};

export type SearchRequest =
  | { kind: 'load'; passages: string[] }
  | { kind: 'document'; id: number; query: Query; limit: number }
  | { kind: 'library'; id: number; query: Query; books: number; hits: number; first: readonly string[] }
  | { kind: 'book'; id: number; query: Query; bookId: string; limit: number };

export type SearchReply = { id: number } & (
  | { document: { total: number; hits: Hit[] } }
  | { library: LibraryHits }
  | { book: BookHits | null }
  | { failed: true }
);

let loaded: { passages: string[]; index: WordIndex } = { passages: [], index: buildWordIndex([]) };

function perPassage(matches: readonly Match[]) {
  const groups = new Map<number, Match[]>();
  for (const match of matches) {
    const group = groups.get(match.passage);
    if (group) group.push(match);
    else groups.set(match.passage, [match]);
  }
  return groups;
}

function searchDocument(query: Query, limit: number) {
  const { total, matches } = findMatches(loaded.index, query, limit);
  const hits = [...perPassage(matches)].flatMap(([passage, group]) => (
    excerptsOf(loaded.passages[passage]!, query, group).map((excerpt) => ({ ...excerpt, passage }))
  ));
  return { total, hits };
}

/** Word lists of books that were searched already. An ordinary novel takes about 300 KB. */
const known = new Map<string, { key: string; words: StoredWords; bytes: number }>();
const maxKnownBytes = 96_000_000;
let knownBytes = 0;

function forget(bookId: string) {
  knownBytes -= known.get(bookId)?.bytes ?? 0;
  known.delete(bookId);
}

async function wordsOfBook(bookId: string, key: string): Promise<StoredWords | null> {
  const found = known.get(bookId);
  if (found?.key === key) return found.words;
  forget(bookId);
  const [words] = await readIndexParts(bookId, 1) as [StoredWords?];
  if (!words) return null;
  const bytes = words.index.words.length + words.index.places.byteLength + words.index.starts.byteLength;
  // When there is no more room, the rest is read each time. A list that pushed out an older one would leave nothing
  // to find: every search takes all books in the same order.
  if (knownBytes + bytes <= maxKnownBytes) {
    known.set(bookId, { key, words, bytes });
    knownBytes += bytes;
  }
  return words;
}

/** The part of the book with a passage and one part on each side, because a place also names the words around it. */
async function hitsOf(bookId: string, words: StoredWords, query: Query, matches: readonly Match[]): Promise<StoredHit[]> {
  const { chunkStarts, chapters } = words;
  const byChunk = new Map<number, Match[]>();
  for (const match of matches) {
    const chunk = chunkStarts.filter((start) => start <= match.passage).length - 1;
    byChunk.set(chunk, [...byChunk.get(chunk) ?? [], match]);
  }
  const hits = await Promise.all([...byChunk].map(async ([chunk, group]) => {
    const first = Math.max(0, chunk - 1);
    const last = Math.min(chunkStarts.length - 1, chunk + 1);
    const { document, chapters: ofBlock } = toDocument(words, await readIndexParts(bookId, first + 2, last + 2) as StoredPassages[]);
    return [...perPassage(group)].flatMap(([passage, inPassage]) => {
      const at = passage - chunkStarts[first]!;
      const block = document.blocks[at];
      if (!block) return [];
      return excerptsOf(passageOf(block), query, inPassage).flatMap((excerpt) => {
        const place = placeOf(document, block, excerpt.start, excerpt.end, chapters[ofBlock[at]!] ?? null);
        return place ? [{ ...excerpt, ...place }] : [];
      });
    });
  }));
  return hits.flat();
}

/** The newest question about the library. Older ones are given up when it arrives, and their askers know. */
let latest = 0;

const nameOf = ({ id, name }: StoredBook) => ({ bookId: id, name });

/** How long a search may go on before a newer question is let in. */
const turnMs = 30;

async function searchLibrary({ id, query, books, hits, first }: Extract<SearchRequest, { kind: 'library' }>): Promise<LibraryHits | null> {
  const states = await readIndexStates();
  const stored = new Set(states.map(({ book }) => book.id));
  for (const bookId of known.keys()) if (!stored.has(bookId)) forget(bookId);
  let turn = performance.now();
  const result: LibraryHits = { books: [], names: new Map(), total: 0, searched: 0, notSearched: [], incomplete: [] };
  const found: (BookHits & { words: StoredWords; matches: Match[] })[] = [];
  for (const state of states) {
    const { book } = state;
    if (state.state !== 'searchable') {
      result.notSearched.push({ ...nameOf(book), reason: state.state });
      continue;
    }
    const words = await wordsOfBook(book.id, state.key);
    if (performance.now() - turn > turnMs) {
      // Word lists from memory come without a pause in which a message could arrive.
      await new Promise((resolve) => { setTimeout(resolve); });
      turn = performance.now();
    }
    if (latest !== id) return null;
    if (!words) {
      result.notSearched.push({ ...nameOf(book), reason: 'unindexed' });
      continue;
    }
    result.searched += 1;
    if (book.text.failedPages.length > 0) result.incomplete.push({ ...nameOf(book), pages: book.text.failedPages.length });
    const { total, matches } = findMatches(words.index, query, hits);
    result.total += total;
    if (total > 0) {
      result.names.set(book.id, book.name);
      found.push({ bookId: book.id, total, hits: [], words, matches });
    }
  }
  const places = new Map(first.map((bookId, place) => [bookId, place]));
  const placeOfBook = ({ bookId }: BookHits) => places.get(bookId) ?? first.length;
  found.sort((a, b) => placeOfBook(a) - placeOfBook(b) || b.total - a.total);
  await Promise.all(found.slice(0, books).map(async (each) => {
    each.hits = await hitsOf(each.bookId, each.words, query, each.matches);
  }));
  result.books = found.map(({ bookId, total, hits: shown }) => ({ bookId, total, hits: shown }));
  return latest === id ? result : null;
}

async function searchBook(query: Query, bookId: string, limit: number): Promise<BookHits | null> {
  const state = await readIndexState(bookId);
  const words = state?.state === 'searchable' ? await wordsOfBook(bookId, state.key) : null;
  if (!words) return null;
  const { total, matches } = findMatches(words.index, query, limit);
  return { bookId, total, hits: await hitsOf(bookId, words, query, matches) };
}

async function answer(request: SearchRequest): Promise<SearchReply | null> {
  switch (request.kind) {
    case 'load':
      loaded = { passages: request.passages, index: buildWordIndex(request.passages) };
      return null;
    case 'document':
      return { id: request.id, document: searchDocument(request.query, request.limit) };
    case 'library': {
      latest = request.id;
      const library = await searchLibrary(request);
      return library && { id: request.id, library };
    }
    case 'book':
      return { id: request.id, book: await searchBook(request.query, request.bookId, request.limit) };
  }
}

self.addEventListener('message', ({ data }: MessageEvent<SearchRequest>) => {
  answer(data)
    .catch((): SearchReply | null => ('id' in data ? { id: data.id, failed: true } : null))
    .then((reply) => { if (reply) self.postMessage(reply); });
});
