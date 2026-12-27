# Local storage handoff

**Assignment owner** `storage`. Lead integrates and publishes.

**Scope** Staged import, recovery and range reads (M1), then stored text, reading places and highlights (M2), reading pages ahead (M3), settings, a copy of the finished text and the stores of version 3 (M4), and the records of the library, the notes, the reading time and the corrections (M5), which [Library](library.md) and [Notes](notes.md) describe. The search index and the scenes (M6) are in [Search](search.md) and [Environments](environments.md). The decisions are in [ADR 0008](../adr/0008-staged-local-storage.md) and [ADR 0010](../adr/0010-stored-books-and-resumable-text.md).

**Owned paths** `apps/web/src/storage/`, `tests/storage.spec.ts`, `tests/persistence.spec.ts`, `scripts/large-pdf.mjs`, `scripts/large-pdf-measure.mjs`, this file and ADR 0008. The offline setup (`apps/web/src/offline-setup.tsx`, `apps/web/build/`, `tests/offline-lab.spec.ts`) is described in [ADR 0004](../adr/0004-offline-lab-cache.md).

## Interfaces

The UI never touches IndexedDB or private files. It uses these functions.

| File | Use |
| --- | --- |
| `library-db.ts` | Record types, the `reader-library` schema (version 3), its upgrades, and `deleteBookData`. |
| `idb.ts` | One lazy connection per tab or worker. Fails as `blocked` while an older tab keeps the database open, and as `newer` for a later schema. |
| `journal.ts` | Books and imports. `deleteBookRecord` removes a book from every store in one transaction. |
| `book-pages.ts` | Extracted pages and the resume point. `textVersions` is here. |
| `read-pages.ts` | `readPages`, the only code that turns a PDF into text. Pages are saved one after another in order. Meanwhile only the extraction of the next page is prepared, never its recognition. |
| `prepare-book.ts` | `prepareBook(bookId, options)`. Runs `readPages` for a stored book under a lock, from the first page that is missing or out of date. |
| `built-texts.ts` | A copy of the finished text of a book with 40 pages or more, so that it opens fast. Safe to delete at any time. |
| `reading.ts` | Highlights and the reading position of a book. |
| `preferences.ts` | One settings object for each id, such as `reader` or `book:<id>`. The part of the app that owns an id checks its value. Change an object with `changePreference(id, change)`, which reads and writes in one transaction, so that no tab undoes another one. `onPreferenceChange(id, listener)` hears the other tabs. |
| `assets.ts` | Reads the small files that the app keeps beside the books. |
| `library-records.ts` | Record types of the stores that M4 added, as far as they are used, and how the ids of preferences are made. |
| `open-stored-pdf.ts` | `openStoredPdf(id, { password?, onReadError? })` resolves to `{ fileId, promise, close, isHeavy }`. |
| `file-store.ts`, `stores.ts` | The port for immutable files and its two adapters. |
| `storage-jobs.ts` | `importPdf` and `checkStoredBook`, both in a worker. |
| `recover.ts` | `recoverStorage` settles interrupted work, `deleteBook` deletes a book. The library lists the books, with `library-list.ts`. |
| `changes.ts` | Tells this tab and the others what changed, for example the library, the highlights of a book, a setting or a search index. |
| `persistence.ts` | Asks the browser to keep the files, once after the first added book of a visit. |
| `activity.ts`, `check-status.tsx`, `storage-use.tsx` | The check of a stored file, what it says, and the space in use. |

- **Raise `textVersions`** when `document/extract-page.ts` or the recognition finds something else in the same file. Changes to `reconstruct.ts` need nothing, because a built text only counts for the code that built it. Both versions are 2 since M3: the extraction sees tall signs and hidden text layers, and the recognition cuts word boxes that overlap. Books stored by M2 are read again when they are opened, and their old text stays readable meanwhile. A new `extraction` version does not read pages with recognized text again. The reasons are in ADR 0010.
- The page with index 0 also holds `outline`, the table of contents of the PDF. It is read when a pass over the pages starts at the first page.
- Version 3 prepares stores that M5 to M8 fill, see [DATA_MODEL.md](../DATA_MODEL.md#stores-of-version-3). A new store with something about a book also belongs in `bookStores`, or deleting a book leaves it behind.
- A built text is an asset with the id `text:<bookId>` and the kind `text`. Its key names the worker script (whose file name changes with the code), the file, the page count and the state of the pages. Any difference makes a new one. It goes with the book in the same transaction and does not belong in a backup. Only a production build stores it.
- Pictures and other small files are stored as `{ bytes, type }`, never as a `Blob`. A private WebKit window refuses a `Blob` in IndexedDB. Read and write them with `getAsset` and `putAsset` in `assets.ts`, which still read a `Blob` of an older version. Read the bytes before the transaction starts, or it ends while they are read.
- A tab that is closed gives up its preparation at `pagehide`. Before that, Chromium could keep the closed tab and its lock for up to 48 seconds. Now another tab goes on after 0.4 to 1.5 seconds (12 runs).
- `onReadError` fires when the file stops being readable while open. PDF.js would leave later requests for the same bytes waiting.
- `isHeavy()` is true after 64 MiB have been read. PDF.js keeps what it reads, so both the preparation and the reader then open the file again.
- Each opened file has its own PDF.js worker, and `close()` terminates that worker after one second if PDF.js has not finished cleaning up. A unit test compares its security options with `openPdf`.
- `problem` on a book remembers that it needs a password or could not be opened. `pageCount` is null until the book was opened once.
- Adding a PDF that is already stored reads the stored copy back in full. An intact copy stays, and the library says under which name. A damaged or missing one is replaced and its text is read again. The place and the highlights stay.
- `useStorageStart` opens the library and calls `recoverStorage`. An app that opens elsewhere must do the same.
- Failures are `StorageError` with a `code`. The sentence people read comes from `explain(code, name)` in `errors.ts`.
- `displayName` in `apps/web/src/file-name.ts` makes a file name safe to show. The stored name is not changed.

## Measurements

Since M5 a book is added in the library and opened from there. `scripts/large-pdf-measure.mjs` takes that way too, so its next numbers for opening after an import cannot be compared with those below.

### M3, 2026-12-27

The 1,000-page file of 2.9 MB, a production build of M2 and one of M3, one after the other on the machine described below, in headless Chromium. One run for the preparation, two for a new browser, four for a reload.

| | M2 | M3 |
| --- | --- | --- |
| Import until the first page can be read as a book, s | 15.6 | 1.8 |
| Import until all pages are prepared, s | 15.6 | 11.9 |
| Open the prepared book in a new browser, until a page of text shows, s | 5.1, 5.1 | 4.2, 3.0 |
| Reload the open book, until a page of text shows, s | 4.5 to 5.0 | 2.9 to 3.0 |
| Reload the open book, until the page numbers show, s | 4.5 to 5.0 | 3.7 to 4.3 |

What was left of the time was building the text from its pages. Since M4 the finished text is stored for books of 40 pages or more.

### M2, 2026-12-26

One run per file with `scripts/large-pdf-measure.mjs`. Windows 10 Pro 19045, Intel Core i7-8665U, 16 GB RAM, Playwright headless Chromium 161.0.8219.4. Other builders were using the machine, and load can double these times.

| | 1,000 pages, 2.9 MB | 250 MB, 50 pages | 252 MB, 1,000 pages |
| --- | --- | --- | --- |
| Whole import, s | 0.5 | 9.3 | 5.5 |
| Page jump in the original while text is prepared, median of 20, ms | 247 | 336 | 324 |
| Slowest of these jumps, ms | 399 | 599 | 995 |
| Import to finished text, s | 38 | 35 | 93 |
| Reload to the open book, s | 6.1 | 2.1 | 9.9 |
| Longest main thread task at that reload, ms | 106 | none over 50 | 146 |
| Peak renderer memory, resident / private, MiB | 439 / 368 | 695 / 1,061 | 546 / 880 |

- Before the book was built in a worker, the reload of the 1,000-page file blocked the tab for 4.7 s.
- Private memory is high because the reader and the preparation each have the PDF open, and PDF.js reserves a buffer as large as the file for each. The untouched part is not resident. This may be too much for a phone.

### M1, 2026-12-24

These figures are from the M1 panel. Import and range reads have not changed since. "Extract all text" was plain text without recognition and cannot be compared with M2.

2026-12-24, Windows 10 Pro 19045, Intel Core i7-8665U, 16 GB RAM, Playwright headless Chromium 161.0.8219.4, new persistent profile per file. Median of three runs with the range in brackets. Other builders were using the machine, at about 23% CPU before each run.

| | 1,000 pages, 2.9 MB | 250 MB, 50 pages | 252 MB, 1,000 pages |
| --- | --- | --- | --- |
| Whole import, s | 0.37 (0.31–0.38) | 5.5 (4.7–6.3) | 5.3 (4.2–5.7) |
| Copy and hash, MB/s | not meaningful | 84 (82–112) | 101 (85–116) |
| Read back and verify, s | 0.02 (0.02–0.03) | 1.6 (1.6–2.3) | 1.8 (1.7–1.9) |
| Open to first page, s | 0.27 (0.27–0.51) | 0.84 (0.83–0.85) | 0.85 (0.34–0.97) |
| Page jump, median of 20, ms | 87 (85–103) | 136 (133–142) | 241 (240–255) |
| Slowest jump in any run, ms | 143 | 455 | 547 |
| Extract all text, s | 5.4 (4.9–5.4) | 2.9 (2.8–4.6) | 16.6 (14.1–19.7) |

Peak renderer process memory in MiB, highest of the three runs, as resident / private. Private memory includes reserved pages that were never touched.

| | 1,000 pages | 250 MB | Combined |
| --- | --- | --- | --- |
| Idle panel | 113 / 37 | 112 / 37 | 112 / 37 |
| Copy and verify | 122 / 48 | 207 / 135 | 209 / 136 |
| Counting pages after the copy | 126 / 57 | 207 / 300 | 209 / 298 |
| First page | 150 / 70 | 187 / 334 | 160 / 315 |
| 20 page jumps | 181 / 84 | 338 / 418 | 237 / 359 |
| Extract all text | 298 / 207 | 308 / 387 | 365 / 451 |

The page's own JavaScript heap stayed at or below 9 MiB, except 23 MiB after extracting the 1,000-page file. Worker heaps are not in that figure but are in the process totals.

What the numbers mean:

- Importing and opening never bring the whole file into resident memory in Chromium. Private memory does rise by about the file size as soon as PDF.js opens it, because PDF.js allocates a buffer of that length. The "bounded memory" goal is met for resident memory and missed for reserved memory.
- Resident memory grows with every new page viewed and can approach the file size in a long session. Only extraction releases it, by reopening. In one run each on the combined file, reopening lowered the resident peak from 508 to 302 MiB.
- PDF.js also reads a page's images when asked for its text, about 265 KB per page in the combined file. That is why its extraction takes three times as long.
- Hashing is the slowest step. An earlier run at about 80% CPU load took 18 s to import the 250 MB file and had one 5.1 s page jump.

Hashing 134 MB in 4 MiB pieces, two runs, under load: `hash-wasm` 60–62 MB/s in Chromium and 72–74 in Firefox, `@noble/hashes` 41–47 and 38–40. Web Crypto reached 108–118 and 73–76 but needs the whole file in memory.

## Other browsers

| | Firefox 162.0.1 | Playwright WebKit 27.2 on Windows |
| --- | --- | --- |
| Private files with synchronous handles | Works | Not supported by this build, falls back to IndexedDB |
| Storage suite as it was then | 23 of 25. The two quota cases need a Chromium-only test control | See below |
| 250 MB import, first page, median jump | 12.5 s, 1.6 s, 340 ms | 28 s, 5.2 s, 487 ms |
| Combined import, first page, median jump | 9.1 s, 1.5 s, 293 ms | No result, the page crashed |
| Extract 1,000 text pages | 13.8 s | 94 s |

These are single runs without memory figures, from before the fixes that followed the M1 review. The other browsers were not run again after them.

Playwright's WebKit is not Safari, so this says little about Apple devices. In that build:

- The IndexedDB contract, the fallback, resume after reload, the extraction lock, a live copy in another tab and the 360 px layout pass.
- The restart and two-tab tests complete the import, then fail where the test itself inspects private files. Most other cases fail for the same reason.
- The CSP cases fail under Playwright's request interception. With the header sent by a real server, import and rendering work with `wasm-unsafe-eval` and fail without it, as intended.
- **Open:** the page crashed in all five measurement runs on the combined file, at least once while jumping and at least once while extracting. Separate probes of 20 jumps and of 150 seconds of extraction did not crash. The cause is unknown. Process memory reached about 1 GB in those probes.

## Not proven

- Safari, iOS, Android, low-memory devices and headed browsers. No phone was tested.
- A tab that is still shutting down holds its lock for up to a few seconds on a busy machine. The Reader then leaves its partial copy alone, and removes it the next time it opens.
- Browsers without Web Locks. The two-minute rule has a unit test only.
- The very last move in WebKit. A place whose write is still under way when the page goes can be lost there. The tests wait half a second before they reload in WebKit. Chromium and Firefox finish such a write.
- Power loss, a killed browser process, and eviction by the browser. The tests close or reload the tab.
- A real full disk. The quota tests lower Chromium's quota.
- Other PDFs. The large files are synthetic, with uncompressed random images. Compressed scans will cost more to decode.
- An exact duplicate is recognized only after a full copy, so it needs free space for that copy.

## Verification and resume point

Results of M4 on 2026-12-27:

```sh
pnpm exec vitest run                                                        # 894 passed
pnpm typecheck                                                              # clean
READER_OUT_DIR=dist-m4 pnpm build                                           # built
READER_OUT_DIR=dist-m4 E2E_PORT=4246 pnpm test:e2e --workers=2                # 252 passed
```

The specs `original`, `reader-turn`, `persistence` and `reading-parts` also ran in Firefox (78 passed, 3 skipped) and in Playwright's WebKit on Windows (73 passed, 8 skipped). Each skipped test names its reason.

The tests start `scripts/serve.mjs`. Run one browser suite at a time, because load alone can make them time out.

To repeat the measurements, serve a production build and pass its address. The script creates missing files in `.cache/large-pdf/`. Delete that folder afterwards, it holds about 500 MB.

```sh
node scripts/large-pdf-measure.mjs http://127.0.0.1:4177 chromium
```

Next, find the WebKit crash on a real Mac and measure on a mid-range phone.
