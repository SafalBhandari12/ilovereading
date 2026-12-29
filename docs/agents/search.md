# Search agent

**Role** `search`
**Scope** P14 in M6: search in one book and in the library. Decision in [ADR 0016](../adr/0016-search-index.md).
**Status** Works in the reader and the library, tested in Chromium only.

## Interfaces

- `search/search-panel.tsx`, default export `SearchPanel({ bookId, document, onGoTo, chapters?, isPartial? })`. Searches the open document in a worker, so it also finds text that is not indexed yet. Pass `isPartial` while text is still being prepared.
- `search/library-search.tsx`, default export `LibrarySearch({ query?, onGoTo? })`. With `query` it has no field of its own. A match opens the book through `goToPlace`.
- `search/update-index.ts`: `updateSearchIndex(bookId)` builds the index of one book if it is old. Call it when the text of a book is ready. `updateAllSearchIndexes({ retry })` does this for all books. The library search calls it when it opens, and `library/background-work.ts` builds what `booksWithoutIndex()` names while nobody reads. So a forgotten call costs time and not results. Changed corrections are noticed through `storage/changes.ts`.
- A finished index is announced as `index`. `getIndexing().revision` follows it for the library, at most every 3 seconds (`calmly.ts`), and `useIndexRevision(bookId)` for one book. `useAnswer(key, version, ask)` asks the same question again when `version` changes. Do not put a revision into `key`, or the list is built anew and an opened one closes.
- `storage/search-records.ts` is the only code that touches the `search` store. `deleteIndexes()` deletes all of them and is always safe. Raise `indexFormat` after any change to `words.ts`, `word-index.ts` or `passages.ts`.

## Files

| File | Task |
| --- | --- |
| `words.ts`, `query.ts` | Fold words, read a query |
| `word-index.ts` | Build the index, find places |
| `passages.ts`, `excerpt.ts` | From a document to passages, chapters and locators, and the words around a match |
| `index-worker.ts`, `search-worker.ts`, `client.ts` | Build, answer, and the way to both |
| `use-answer.ts`, `calmly.ts` | Ask while typing, and again when an index changed |
| `demo/` | Test page with made-up books. `node apps/web/src/search/demo/serve.ts` |

## Measurements

2026-12-26, Windows 10, headless Chromium, other builders using the machine. 50 made-up books of 280 pages with about 98,000 words each. Made-up syllables are not real language, so real books will differ.

| Search | p50 / p95 |
| --- | --- |
| "the" | 104 / 118 ms |
| "ba" (many words start with it) | 73 / 118 ms |
| "mo the" | 166 / 239 ms |
| Phrase "of the" | 55 / 59 ms |
| Phrase and a word | 228 / 396 ms |
| Nothing found | 34 / 81 ms |

The first search after a reload took 211 ms. The 50 indexes take 49.3 MB. Building them took 11.0 s without the reconstruction of the text, which the measurement leaves out. No phone and no slowed processor was measured.

**1,000 books**, 2026-12-27, same machine, still shared. 1,000 copies of one made-up novel of 114 pages and about 40,000 words. One run, four searches for each query. "Before" pushed the oldest word list out of memory when the 96 MB were full.

| | Before | Now |
| --- | --- | --- |
| Nothing found, in memory as far as it fits | 1,461 to 1,708 ms | 851 to 1,113 ms |
| "the" | 1,642 to 1,966 ms | 1,103 to 1,299 ms |
| "mo the" | 2,088 to 2,577 ms | 1,444 to 1,883 ms |
| A word typed at 300 ms a letter, from the last letter to the results | 1,328 to 1,333 ms | 819 to 1,331 ms |

The time goes into reading. All 1,000 word lists take 1.4 to 1.6 s to read from the database, and the state of the books about 0.2 s. The lists take 143 MB, so about 670 of these books fit into memory, and the rest is read for each search. A higher limit would help such a library, but it was not raised, because a phone may close a page that takes more memory.

```sh
node scripts/search-measure.mjs
pnpm exec vitest run apps/web/src/search
pnpm exec playwright test tests/search.spec.ts
```

## Failed or changed

- The first index kept one object for each place. Common words were too slow, so places are plain numbers now, and the rarest word of a query is looked at first.

## Not proven

Firefox, WebKit, real phones and screen readers. Search in Chinese, Japanese and Thai is covered by unit tests only.
