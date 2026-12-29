# Hardening agent

**Role** `hardening`
**Scope** M8: feedback, privacy, security, accessibility, other browsers, performance, release steps. Decision in [ADR 0018](../adr/0018-feedback-and-analytics.md), release in [DEPLOYMENT.md](../DEPLOYMENT.md).
**Status** Built and tested on 2026-12-27 against the state of the working folder on that day.

## Files

| Path | Task |
| --- | --- |
| `feedback/feedback-view.tsx` | The form, default export, for `#feedback` |
| `feedback/feedback-section.tsx` | The way to it in the settings, default export, id `feedback` |
| `feedback/project.ts` | The one address of the project page |
| `feedback/message.ts`, `facts.ts` | Text, address of the public form, the complete list of facts |
| `storage/drafts.ts`, `feedback/use-draft.ts` | The unfinished message, one for all tabs |
| `tests/privacy.spec.ts`, `recording-server.ts` | Writes down every request of a day of reading |
| `tests/security.spec.ts`, `hostile-pdfs.ts` | Harmful and broken files, made while the test runs |
| `tests/accessibility.spec.ts` | axe, keyboard, zoom, system colours, less motion |
| `playwright.all.config.ts` | Firefox and WebKit |
| `scripts/check-assets.mjs` | Origin, licence and limits of every shipped file, and a comparison with a live site |
| `scripts/measure-app.mjs` | The targets of TESTING.md |

## Rules

- A tab never writes a draft over one that it has not seen. `saveFeedbackDraft` gets both, and says when it did nothing.
- A new view needs a line in the three lists of `tests/accessibility.spec.ts`: axe, zoom and large text.
- `tests/privacy.spec.ts` compares each request with the files in `READER_OUT_DIR`, so it needs the build that the server shows.
- A new fact in the feedback form has to be added to the list in `tests/feedback.spec.ts` first. Nothing about the library may be in it.
- The app never says that a message was sent, because it cannot know.
- A new shipped file needs a line in the table of `ASSET_LICENSES.md`, or `check-assets` fails.
- axe is a tool for tests only (`@axe-core/playwright`, MPL-2.0). It never gets into the build.

## Commands

```sh
READER_OUT_DIR=dist-hard pnpm build
READER_OUT_DIR=dist-hard E2E_PORT=4238 npx playwright test tests/{feedback,privacy,security,accessibility}.spec.ts --fully-parallel --workers=2
READER_OUT_DIR=dist-hard E2E_PORT=4238 npx playwright test --config playwright.all.config.ts --project firefox --workers=1
READER_OUT_DIR=dist-hard E2E_PORT=4238 npx playwright test --config playwright.all.config.ts --project webkit --workers=1
pnpm check:assets apps/web/dist-hard
node scripts/measure-app.mjs dist-hard
node scripts/measure-app.mjs dist-hard large
```

## Results on 2026-12-27

Chromium 161 (Playwright 1.66.1), Windows 10, one worker, a fresh build. Four specs: 45 passed, 7 failed. Six failures were the faults 3, 5, 6 and 7, as they were then. The seventh, the keyboard journey, pressed keys before the pages were ready. The test now waits for them, and passed 8 times in a row.

### Faults that were found

All nine are repaired and have tests. What stays of the last two:

- **Nested states (8).** `draw-limit.ts` stops every drawing at 1,000 levels, the one that is searched for print too. A file with 20,000 levels no longer keeps the page busy: no pause was longer than 0.3 seconds, from adding it to the finished text. The original says "Page 1 could not be drawn.", and the book keeps its text and says that text in a picture could not be read. That takes about a minute, because the worker of PDF.js needs so long for the text. The page answers meanwhile. Letters and patterns that are drawings themselves are not counted.
- **Early keys (9).** It was a real gap and not the pause in drawing. Lost were keys in the moment before the first pages, End in a long book whose first pages were ready, Enter while a page went over, and the first letters after Ctrl+F ("lantern" arrived as "tern"). `use-held-keys.ts` keeps keys until their pages are there, and the field of the search comes with the reader. Arrow keys from about 10 milliseconds after the book has the focus were not lost before either. Not kept: keys while "Opening PDF" is shown, because there is no book yet that could take them.

### Other browsers

| | Result | What failed |
| --- | --- | --- |
| Firefox | 209 different tests passed, 9 did not. They come from three runs, because the helper that empties the library needed Chromium | Tool: `newCDPSession`, phone windows with touch hang (3), focus without the Tab key (1), one pixel of drawn letters (2). Older build: bars that hide. Speed: search in 1,000 books took 4.3 s instead of 3 s |
| WebKit | Core journeys only. 38 passed, 9 did not | App: fault 2, since repaired (7), and the box "Prepare books in the background" changes only after it was stored (1). Tool: one pixel of drawn letters (1). Several others failed under load and passed alone |

Later the same day, after the faults were repaired, `library`, `persistence`, `reader-shell`, `original` and `backup` ran in both engines, and no fault of the app was left.

- **Firefox:** what did not pass needs the tools of Chromium (2), a save dialog that Firefox does not have (1), or a phone window that hangs (3).
- **WebKit:** `backup` cannot run, because its tests first write a `Blob`, which this WebKit refuses. Chromium's run of the same file restores and saves a backup in WebKit with a profile on the disk. Of the others, five did not pass: one needs the tools of Chromium, and four make an old library in private files, which this WebKit lacks.
- `offline-worker.spec.ts` starts all three engines by itself, so it belongs to the run of Chromium only.
- A test that reloads right after a choice has to wait for its record. The app stores it at once, but that takes up to 40 milliseconds in WebKit.

With a lasting profile, WebKit adds a book with its cover, opens it, turns pages, highlights and finds all of it after a reload. In a private window the same worked without the cover, before fault 2 was repaired. Highlights on the original page were compared by eye in all three browsers and are on the words.

`openEmptyLibrary` in `tests/reader-page.ts` works in all three browsers, because it deletes the databases and private files from `/help`, a page that does not run the app.

### Performance

i7-8665U, 8 threads, 16 GB, Windows 10, headless Chromium 161 without a graphics card, served on the same machine. **Every number was taken under load** (33 to 89% of the processor in use by others), so they are upper limits and not a benchmark.

| What | Target | p50 | p95 |
| --- | --- | --- | --- |
| Landing page, largest part | 2.5 s | 0.28 s | 0.29 s |
| The same on a slow phone (1.6 Mbit/s, processor 4x slower) | 2.5 s | 0.90 s | 0.94 s |
| New PDF of 13 pages, first page | 3 s | 0.88 s | 0.94 s |
| Start into a known book | 2 s | 1.0 s | 1.6 s |
| The same offline | 2 s | 1.6 s | 1.6 s |
| Library offline | 2 s | 1.0 s | 1.1 s |
| Dictionary | 200 ms | 17 ms | 30 ms |
| Search in a book of 13 pages | 500 ms | 181 ms | 314 ms |
| Highlight shown and stored | at once | 6 ms | 9 ms |
| Page turn, one frame | 16.7 ms | 50 ms | 67 ms |
| 250 MB, first page | no freeze | 12.4 s | once |
| 1,000 pages, first page | no freeze | 0.85 s | once |

The page did not stop answering for longer than 63 ms with either large file, watched until 5 seconds after the first page. **The target for page turns is not shown.** Without a graphics card this says nothing about a real computer, and it has to be measured on one.

## Not proven

- No real Safari, iPhone, Android phone or screen reader. Playwright's WebKit is not Safari.
- A private window of Safari. The repair of fault 2 was tried in Playwright's WebKit only.
- Nothing was deployed. The behaviour of Cloudflare comes from its documentation and source.
- axe finds only a part of the faults that people meet.
- The form for a public issue was never opened on GitHub. Its address was checked.
