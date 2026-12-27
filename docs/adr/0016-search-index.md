# 0016. Search with our own word index, one per book

**Status** Accepted for M6. Builds on [ADR 0010](0010-stored-books-and-resumable-text.md) and [ADR 0015](0015-notes-progress-corrections.md). Covers P09.

Search in one book and in the whole library runs on the device. Nothing that is typed leaves it, and nothing that is typed is stored.

## Words

**One rule for text and query.** A word is folded to one key: compatibility forms joined, lower case, accents and soft hyphens dropped, "ß" as "ss", "æ" as "ae". So "cafe" finds "Café" and a ligature finds its letters. The text that is shown keeps its own spelling. Chinese, Japanese and Thai have no spaces, so there each character counts as a word and a query of several characters is a phrase. Half-width Japanese letters find the usual ones, and an Arabic word that is stretched with a tatweel finds the plain one.

**Broken words.** Words joined by a hyphen, an apostrophe or a line break are indexed apart and as one word, up to four parts. "light-house", "light house" broken at a line end, and "lighthouse" find each other.

**Queries.** All words must occur in the same passage. A word matches by its first letters. Quotation marks ask for whole words in this order. A quotation mark without its partner belongs to a phrase that is still being typed.

## Index

**One per book, in parts.** Each index is a header, a sorted list of words with their places as packed numbers, and the text of the passages in pieces of about 24,000 characters. A library search reads the word lists first, and the text only of books that have a match and are shown. Records are written in one transaction, so half an index is never read.

**Always disposable.** The index is made from the stored pages and can be deleted at any time. The header names what it was made from: the format, the file, the extraction and recognition versions, the pages that are ready or failed, and the number and latest time of the corrections. When one differs, the index is old and is built again. Books with an old index stay searchable in the meantime.

**A worker builds it.** It reconstructs the book as the reader does, applies the corrections and finds the chapters. A lock per book keeps two tabs from doing the same work. Another worker answers searches and keeps word lists in memory, up to 96 MB. Lists that do not fit are read for each search. Pushing out the oldest would leave nothing to find, because every search takes all books in the same order.

**When it is built.** As soon as the text of a book is ready or corrected. Books without a current index, such as those from before there was a search, get theirs from the work on closed books ([ADR 0013](0013-library.md)), after all texts and while nobody reads. The library search also asks for what is missing, because then somebody waits for it.

**Places.** A match is a `Locator`, the same record that highlights and the reading position use. A match therefore opens at the right words, whatever the font size is.

## Several tabs

A finished or deleted index is announced to all tabs. The same words are then searched again quietly, in the library and in the panel of the open book. The library does this at once and then at most every 3 seconds, so hundreds of new books cause a few searches and not hundreds. Books that are shown keep their order, new ones come after them, and an opened list stays open. So nothing moves under the pointer. The order by number of matches comes back with the next question.

## Honest results

The library names books that have no text yet or are not indexed, and books of which some pages could not be read. "Nothing found" is never said about a book that was not searched.

## Considered and not chosen

- **A search library** (MiniSearch, FlexSearch, Lunr). They rank documents, but do not give exact places for phrases, prefixes and broken words. We would have written this part anyway.
- **Scanning the stored text without an index.** For 50 books this means decoding every page of every book for each query.
- **SQLite with full text search in WebAssembly.** About a megabyte more to load, and a second storage engine beside IndexedDB.

## Limits

- A phrase does not go across two paragraphs.
- Page headers and footers that the reader leaves out are not searched, and neither are words inside pictures.
- There is no search by meaning, no word stems ("ran" does not find "run") and no tolerance for typing mistakes.
- Results are in the order of the book. Books are not ranked by relevance.
