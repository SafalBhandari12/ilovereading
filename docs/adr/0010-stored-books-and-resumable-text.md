# 0010. Store extracted pages, and anchor reading data to the original PDF

**Status** Accepted for M2. Builds on [ADR 0008](0008-staged-local-storage.md) and replaces its parts about counting pages and extracting plain text.

## What is stored

The Reader imports every PDF before it opens it. The database `reader-library` has version 2 with five stores. Version 3 is described below.

| Store | Key | Record |
| --- | --- | --- |
| `books` | `id`, unique index on `sha256` | File, name, size, page count, problem, and `text`: versions, next page, saved pages, failed pages |
| `imports` | `id` | Unfinished copies, as in ADR 0008 |
| `pages` | `[bookId, pageIndex]` | One `SourcePage`, with recognized text, plus the versions that made it and whether it failed |
| `annotations` | `id`, index on `bookId` | One highlight with its locator |
| `positions` | `bookId` | Reading mode, place, and `adviceSeen` once the reader has answered the advice to read the original pages |

Only pages are stored, not the finished book. The book is rebuilt from its pages at each opening. A better reconstruction therefore needs no migration and no new version. The cost is about 4 seconds for 1,000 pages on the test machine. It runs in a worker that reads the pages itself, so the tab stays responsive.

**Added in M3** The database keeps version 2. The first page of a book also holds the table of contents of the PDF, as an optional field of its record. It is read again with the pages, so no upgrade step is needed. While a long book is prepared for the first time, its pages so far are built into a text that is only good for now and is never stored.

**Added in M4** The database goes to version 3. The step adds every store that is planned, and only `preferences` and `assets` are used so far. M5 to M8 fill the others. A step to a new version waits until no tab uses the old one, so one step costs readers less than three. The step only adds empty stores and changes no record. Deleting a book already clears all of them. [DATA_MODEL.md](../DATA_MODEL.md#stores-of-version-3) lists them.

For books of 40 pages or more the worker also keeps a copy of the finished text in the `assets` store. It is a cache and not a source: its key names the exact code and pages it was built from, anything else is ignored and replaced, and nothing refers to it. It can be deleted at any time, is left out of backups, and a copy that is damaged is built again. The reasons against storing the finished book, below, therefore do not apply to it.

## Preparing the text

There is one pipeline, `readPages`. It reads a page, checks it for damage, recognizes scans, and hands the result over before the next page is recognized. Only the extraction of the next page runs ahead. For a stored book, the page and the next page number are saved in one transaction. Closing the tab costs at most the page being read.

Each page carries an extraction version and, if it was recognized, a recognition version. After an update, the next opening starts a new pass from page 0. Old pages stay in place until their replacement is saved, so the book stays readable all the time. The reader keeps the old text until they choose to see the new one. A page that was fine is never replaced by a failed one.

A new extraction version reads only pages without recognized text again. A scanned page takes seconds and its text comes from the recognition, so it waits for a new recognition version. The consequence is that an improvement to the extraction does not reach the digital parts of a page that also has recognized text. If a change matters there, raise both versions.

Preparation belongs to the open book. It stops when the book is closed and goes on at the next opening. It also stops when the tab is closed, at `pagehide`, because the browser can keep a closed tab and its lock for many seconds. This keeps a password in memory only while its book is open. A Web Lock lets one tab prepare a book. A second tab shows the original pages, waits for the lock, and takes over when the first one finishes or is closed.

## Places and highlights

A PDF never changes, so the original page, the boxes on it and the quoted words say where something is. Block ids and offsets are only tried first. The words must be found at the same spot of the same page. If they are not, or if two places fit and the words around them do not decide it, the highlight stays unresolved. It is listed, can be removed, and is still drawn on the original page. A locator is never rewritten. A reading position may fall back to the nearest text on its page, because a near place is still useful there.

Each highlight is its own record and is only called saved after its transaction has ended. Two tabs cannot overwrite each other's highlights. The position is one record, and the last tab to move wins.

## Versions and tabs

The change from version 1 runs in the upgrade transaction. It keeps books and files and drops the plain text of version 1, which no book can be built from. If a tab with an older version keeps the database open, the app says so and goes on by itself once that tab is closed. A database of a newer version is refused and not touched.

Deleting removes the records of all stores in one transaction, then the file. If that is interrupted, the next start finds a file without a record and removes it.

## Passwords

The password goes to PDF.js and is kept in the memory of the open book only. The text prepared from the PDF is stored without encryption, like that of every other book. The form says so.

## Without storage

If the browser cannot store files, the PDF opens from memory with the old limit of 32 MB, and a notice stays visible that nothing is kept. If the storage is only full, the reader is asked first.

## Considered and not chosen

- **Storing the finished book.** It opens faster, but each change to the reconstruction would need a version, and highlights would depend on block ids.
- **A second set of pages during an upgrade.** It doubles the space. Replacing one page at a time already leaves a complete text at every moment.
- **Preparing closed books in the background.** It would need the password after the book is closed, and it would compete with the book being read.
