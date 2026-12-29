# Engineering status

## M0 foundation

The pnpm workspace, strict TypeScript, lint, Vitest, Vite build and Playwright production smoke are in place. The lab at `/app` checks a dedicated worker round trip and write/read with cleanup in IndexedDB and OPFS. Secure context, Canvas 2D, WebAssembly and the service worker API are also checked. See [ADR 0001](adr/0001-browser-workspace.md) and the [fixture manifest](../fixtures/README.md).

### Evidence

Cloud Linux, Node 24.22.3, pnpm 11.25.0, Chromium 156.0.8078.79.

| Command | Observed result |
| --- | --- |
| `pnpm install --frozen-lockfile` | Frozen workspace install passed |
| `pnpm lint`, `pnpm typecheck`, `pnpm build` | Passed |
| `pnpm test` | 1 passed |
| `PLAYWRIGHT_CHROMIUM_EXECUTABLE=/usr/bin/chromium pnpm test:e2e` | 1 passed against built output on loopback, with keyboard activation and a 360 px viewport |

GitHub Actions repeats the quality checks. Remote runner results and other browser/device results are pending.

## M8 launch hardening

The app was attacked, measured and checked before a release. See [Hardening](agents/hardening.md), [ADR 0018](adr/0018-feedback-and-analytics.md) and [Deployment](DEPLOYMENT.md).

| Requirement | State |
| --- | --- |
| P03, P25 | A server that writes down every request saw none with anything about a book. Each request was for a file of the build. Feedback is written in the app and passed on by the reader. All tabs share one draft, and none replaces what it has not seen. There are no analytics, so there is no question about them |
| P28 | Harmful and broken files are refused or shown as far as they go, and the page keeps answering |
| P04 | Keyboard, zoom, system colours, less motion and the rules of axe are tested on every view |
| P20, P24 | Targets are measured by a script. Release steps with the domain, headers and a comparison with a live site are ready. A clone on Windows and one with the line endings of Linux give the same build, byte for byte. Nothing has been published |

Windows 10, Node 24.22.1, Chromium 161, 2026-12-29: `pnpm lint`, `pnpm typecheck`, `pnpm build` and `pnpm check:assets` passed, `pnpm test` 1249 passed, `pnpm test:e2e` 554 passed in seven parts. A restart of the computer broke off one part and disturbed another, where two tests failed. Both tests now wait for what they need, and both parts passed when they ran again as a whole. This is with the repairs after the reviews. Two unit tests that could fail on a busy computer were repaired: the sample PDFs are opened one after another, and a test with a file of 30 MB has more time.

Not proven: Safari, phones, screen readers, a private window of Safari, the behaviour of the real host. The target for page turns has to be measured on a computer with a graphics card.

## M7 offline and recovery

The app says whether it works without a connection, updates only when asked, and can save and restore the whole library. See [Offline](agents/offline.md), [Backup](agents/backup.md), [ADR 0004](adr/0004-offline-lab-cache.md) and [ADR 0017](adr/0017-backup-format.md).

| Requirement | State |
| --- | --- |
| P05 | Saving for offline use shows its size and progress, can be stopped and goes on. Every file is checked by its hash and repaired. The app can be installed |
| P23 | A new version is loaded beside the old one and starts when the reader says so. An interrupted update continues. A restart waits for running work, and a tab with something typed and not saved, or with a book that is not stored, keeps its version |
| P16 | One ZIP file with books, notes, reading time, settings and own files. A restore reads all of it first, shows what will happen, and then merges or replaces in one step. Only what the reader changed counts as a change. When the library is another one than the reader confirmed, the restore stops. Notes can be saved as Markdown or JSON. A reminder can be set |
| P22 | An original can be saved out of the library again |

Windows 10, Node 24.22.1, Chromium 161, 2026-12-29: `pnpm lint`, `pnpm typecheck`, `pnpm build` and `pnpm check:assets` passed, `pnpm test` 1242 passed, `pnpm test:e2e` 489 passed in six parts. This is with the repairs after the first review and one that the author found later.

Not proven: Firefox and WebKit with the whole suite, Safari, phones, a library of many gigabytes. `tests/offline-worker.spec.ts` runs the worker in three engines.

## M6 search, packs and experience

Words are found in one book and in all of them, and the reader gets scenes, a tour and a landing page. See [Search](agents/search.md), [Dictionary](agents/dictionary.md), [Environments](agents/environments.md), [Tour, settings and landing page](agents/onboarding-and-landing.md), [ADR 0014](adr/0014-environments.md) and [ADR 0016](adr/0016-search-index.md).

| Requirement | State |
| --- | --- |
| P14 | Search in the open book, also while its text is prepared, and in all books. A match opens at its place. Books from before the search are made searchable while nobody reads, and results follow what another tab does. A word is looked up beside the text. The English dictionary can be saved on the device and removed again |
| P13 | Four scenes with light and computed sound, own pictures and sounds, own combinations, the same in all tabs. The original pages are shown without picture and light. Sound never starts by itself |
| P19 | A tour that can be tried, left, continued and repeated. It is offered and never opens by itself |
| P12, P18 | All settings in one place, each with an address |
| P17 | Landing page, help, privacy and licences, without scripts |
| P24 in part | `pnpm check:assets` checks the origin, the licence and the size of every shipped file |

Windows 10, Node 24.22.1, Chromium 161, 2026-12-29: `pnpm lint`, `pnpm typecheck`, `pnpm build` and `pnpm check:assets` passed, `pnpm test` 1115 passed, `pnpm test:e2e` 433 passed in six parts. This is with the repairs after the first review.

Not proven: Firefox and WebKit with these changes, Safari, phones, screen readers. Nobody has listened to the sounds. English is the only dictionary and the only language of the text recognition.

## M5 library and annotation

PDFs have a library, and what somebody adds to a book stays with it. See [Library](agents/library.md), [Notes](agents/notes.md), [ADR 0013](adr/0013-library.md) and [ADR 0015](adr/0015-notes-progress-corrections.md).

| Requirement | State |
| --- | --- |
| P01, P11, P21 | Many files are added at once, each with its result. Title, author and cover come from the PDF or from the reader. Collections, tags, favourites, status, filters, sorting, covers or list. Deleting says what goes. New books are prepared while the app is open, and give way to somebody who reads or adds files in any tab |
| P10 | Highlights, notes and bookmarks in the book and on the original pages, one list for a book and one for all books, undo. A place that is not found is marked and never moved. Two tabs keep each other's changes, and a form warns when its own field was changed elsewhere |
| P08 | A passage can be corrected, undone and restored. A wording that was typed and not saved is kept and listed. The PDF and the extracted text stay as they are. When the text is read differently later, the reader decides |
| P15 | Reading time, pages and chapters read, days and sessions. The numbers are an estimate, and the page says how they are made |
| P12, P17 in part | Light and dark, and a menu for wide windows, tablets and phones. The settings show only what exists: appearance, library, offline use, storage, diagnostics and licences |

Windows 10, Node 24.22.1, Chromium 161, 2026-12-29: `pnpm lint`, `pnpm typecheck` and `pnpm build` passed, `pnpm test` 1047 passed, `pnpm test:e2e` 363 passed in six parts. This is with the repairs after the second review.

Not proven: Firefox and WebKit with these changes, Safari, phones, screen readers, a library of 1,000 real PDFs, hours of background work on a phone.

## M4 reading engine

An open book has the whole window, its pages fold when they are turned, and the original pages can be read, zoomed and highlighted as well. See [Reader](agents/reflow.md), [Original pages](agents/original-view.md), [ADR 0011](adr/0011-reader-shell-and-settings.md) and [ADR 0012](adr/0012-original-view.md).

| Requirement | State |
| --- | --- |
| P02 | Original pages and text can be switched at any time and keep the place. A highlight made in one is shown in the other |
| P09 | One page, two pages or scrolling. The page follows the finger or the mouse. With reduced motion pages change at once |
| P12 | Font, size, spacing, margins, width, paper, own colours, turn speed and sound, for all books or for one |
| P18 | Bars that stay or hide, one panel beside the book or as a sheet, a menu on selected text. Notes are M5, the dictionary is M6 |
| P21 | The original pages use at most two limited canvases each. The finished text of a book with 40 pages or more is kept, so it opens faster |
| Data | Version 3 of the database prepares the stores of M5 to M8. Books, highlights and places of version 2 stay |

Windows 10, Node 24.22.1, 2026-12-27: `pnpm lint`, `pnpm typecheck` and `pnpm build` passed, `pnpm test` 894 passed, `pnpm test:e2e` in Chromium 161 252 passed in one run. The specs `original`, `reader-turn`, `persistence` and `reading-parts` also ran in Firefox (78 passed, 3 skipped) and in Playwright's WebKit on Windows (73 passed, 8 skipped). Each skipped test names its reason.

After the repair of six review findings (jumps during a turn, the place in both views, bars over the original pages, a damaged copy of the text, the page bar in a low window), same PC and day: `pnpm lint`, `pnpm typecheck` and `pnpm build` passed, `pnpm test` 895 passed, `pnpm test:e2e` in Chromium 270 passed in three parts. The new tests also passed five times in a row there. The specs `reader-jumps`, `reader-views`, `reading-parts` and `original` also ran in Firefox (58 passed, 3 skipped, each names its reason). WebKit was not run again. A later repair took away the empty strip that a notice left over the original pages when the bars leave. Its new test passed five times and fails without the repair; `reader-views` and `original` were run again after it, 37 passed in Chromium, and `pnpm test` passed again with 895.

Not proven: Safari, real phones and tablets, screen readers. A page turn runs at 60 frames a second on an Intel UHD 620, and at 15 to 20 without a graphics card. In WebKit a page turned at the very moment of a reload can be forgotten.

## M3 reconstruction

The text of a PDF is rebuilt more faithfully, and the reader shows it. See [Reconstruction](agents/reconstruction.md), [Reader](agents/reflow.md) and [ADR 0005](adr/0005-hybrid-reconstruction.md).

| Requirement | State |
| --- | --- |
| P07 | Verse and plays keep their lines, footnotes open beside their mark, chapters are listed, signs that cannot be read safely stay pictures. Text that may be wrong has a notice |
| P02, P21 | A long book can be read after its first 12 pages. The whole text takes over without losing the place |
| P06 | A doubtful word in a scan gives the notice that mistakes are likely |

Two blind reviews compared rebuilt pages with the originals, each on 12 documents that were new to the project:

| Review | Engine | Pages right | Wrong with a notice or picture | Wrong without |
| --- | --- | --- | --- | --- |
| Round 6 | 7 | 76 of 96 | 7 | 13 |
| Round 7 | 8 | 71 of 95 | 5 | 19 |

In round 7 one-column books had 23 of 24 pages right, two-column papers 14 of 23 and scans 6 of 16. The documents differ between the rounds, so the difference may be chance. Versions 9 and 10 fix most faults of round 7 and what the review of the pull request found. They have not been measured on new documents.

Windows 10, Node 24.22.1, Chromium 161, 2026-12-27: `pnpm lint`, `pnpm typecheck` and `pnpm build` passed, `pnpm test` 846 passed, `pnpm test:e2e` 185 passed in one run.

Not proven: Firefox and WebKit with these changes, Safari, phones, screen readers. Not reliable yet: two-column papers with tables and formulas, and scans.

## M2 persistence and import

Books, prepared text, highlights and the reading place stay on the device. See [ADR 0010](adr/0010-stored-books-and-resumable-text.md), [Storage](agents/storage.md) and [Reader](agents/reflow.md).

| Requirement | State |
| --- | --- |
| P01, P21 | A PDF is stored first and then read by byte ranges. Original pages show at once, the text is prepared page by page and goes on after an interruption |
| P22 | Quota, damage, repair, deletion and lasting storage are handled and explained. Without storage a PDF of up to 32 MB can still be read once |
| P10, P15 in part | Highlights and place survive a reload and a new version of the text. Notes, bookmarks and statistics are M5 |
| Password | Asked at each opening and kept in memory only |

Windows 10, Node 24.22.1, Chromium 161, 2026-12-27: `pnpm lint`, `pnpm typecheck` and `pnpm build` passed, `pnpm test` 679 passed. All 156 browser tests passed, but not in one run: on a computer at full load 4 stopped at a time limit and 29 did not start, and those 33 passed when run again.

Not proven: Firefox and WebKit with these changes, Safari, phones, power loss, a really full disk. The 250 MB file peaks at 695 MiB of resident memory, because the reader and the preparation each have it open. That may be too much for a phone. Opening a prepared 1,000-page book takes 6 to 10 seconds.

## M1 feasibility, accepted

Read the [feasibility report](M1_FEASIBILITY_REPORT.md) first. It has the verdict, measurements, known limits and the decisions the owner needs to make. The owner merged M1 on 2026-12-26.

| Area | State | Handoff | Decision |
| --- | --- | --- | --- |
| PDF source view | Works, 600-dpi scans included | [Fixtures](agents/pdf-fixtures.md) | [0002](adr/0002-local-pdf-inspection.md) |
| Text recognition | Works on synthetic scans. Real old scans have many errors | [OCR quality](agents/ocr-quality.md) | [0003](adr/0003-local-english-ocr.md), [0006](adr/0006-ocr-coordinates-and-thresholds.md) |
| Reconstruction | Mostly reliable for modern prose. Not for mathematics, poetry and old scans | [Reconstruction](agents/reconstruction.md) | [0005](adr/0005-hybrid-reconstruction.md) |
| Reader | Works in desktop browsers | [Reflow](agents/reflow.md) | [0007](adr/0007-pagination-and-page-turn.md) |
| Storage | Works in Chromium and Firefox | [Storage](agents/storage.md) | [0008](adr/0008-staged-local-storage.md) |
| Dictionary | Works offline | [Dictionary](agents/dictionary.md) | [0009](adr/0009-english-dictionary-pack.md) |
| Offline use and updates | Works in Chromium | [Storage](agents/storage.md) | [0004](adr/0004-offline-lab-cache.md) |

### Evidence

Windows 10, Node 24.22.1 (the pinned version is 24.22.3), pnpm 11.25.0, 2026-12-25.

| Command | Result |
| --- | --- |
| `pnpm lint`, `pnpm typecheck`, `pnpm build` | Passed |
| `pnpm test` | 662 passed |
| `pnpm test:e2e`, Chromium 161 | 136 passed |
| Same suite in Firefox 162 and Playwright WebKit 27.2 | Run before the last two rounds of fixes, on `3d427d6`: 215 passed, 37 failed, 2 skipped. The causes checked were test tools: no OPFS in Playwright WebKit on Windows, Chromium-only quota control, an offline switch that does not reach the Firefox service worker. One is real: WebKit downloads files again after an interrupted update |
| `pnpm audit --audit-level high` | No known vulnerabilities |

The Quality workflow is switched off in the repository, so GitHub has not repeated these checks. Independent QA and UI reviews are recorded in [M1 review](agents/m1-review.md).

## Requirement traceability

This table tracks full acceptance separately from the M1 evidence. All release acceptance scenarios remain pending.

| PRD IDs | Acceptance scenarios | Milestones | Evidence so far |
| --- | --- | --- | --- |
| P01, P11, P21 | T01, T07 | M1, M2, M5 | Staged import of many files, duplicates, cancel, recovery, 250 MB and 1,000 pages, library with details, collections, tags and filters |
| P02, P06, P07 | T02, T03 | M1, M3, M4 | Selective OCR, hybrid reflow, original view with highlights, coverage ledger, verse, footnotes, chapters. Two blind reviews on new documents |
| P05, P19, P23 | T02, T12, T15 | M1, M6, M7 | Guided offline setup, repair, install, updates that wait for consent, interrupted updates. Tour |
| P08, P10 | T04, T06 | M1, M2, M5 | Highlights, notes, bookmarks and corrections, anchored to the original page and the quoted words |
| P09, P12, P18 | T05, T15 | M1, M4 | One page, two pages, scroll, folding pages, settings for all books or one, bars and panels |
| P13 | T09 | M6 | Four scenes, own files and presets in Chromium |
| P14 | T08 | M1, M6 | Search in one book and in all books, offline English dictionary |
| P15 | T10 | M5 | Reading time, pages and chapters read, days and sessions in Chromium |
| P16, P22 | T11, T13 | M2, M7 | Quota, damage and fallback handling. Backup, merge, replacement, reminders, export of notes |
| P03, P25 | T14 | M1, M8 | Every request of a day of reading recorded. Feedback without a server, no analytics |
| P04 | T13 | M0, M1, M8 | Three desktop browser engines, axe, keyboard and zoom. No real Safari or phone |
| P17, P26 | T07, T15 | M5, M6 | Library with covers or a list, landing page. English only |
| P20, P24, P28 | T16 | M0, M1, M8 | Quality checks, strict content policy, hostile files, measured targets, release steps. Not published |
| P27 | T17 | M1, M8 | Pending |

## Next work

1. The owner answers the open decisions of the [feasibility report](M1_FEASIBILITY_REPORT.md).
2. Try one real iPhone and one real Android phone.
3. Continue with M9, the public beta, after the owner has decided.
4. Measure engine version 12 on new documents, above all two-column papers and scans.
