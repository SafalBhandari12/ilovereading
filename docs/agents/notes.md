# Notes, progress and corrections agent

**Role** `notes`
**Scope** P08, P10 and P15 in M5. Decisions in [ADR 0015](../adr/0015-notes-progress-corrections.md).
**Status** Works in Chromium on its demo page and is used by the reader and the shell.

## Files

| Path | Content |
| --- | --- |
| `apps/web/src/notes/` | `notes-panel.tsx` (one book), `notes-view.tsx` (all books), `note-form.tsx`, filters, undo, export, unfinished text |
| `apps/web/src/progress/` | `use-reading-session.ts`, `stats-view.tsx`, and pure parts: `days.ts`, `reading-clock.ts`, `sessions.ts`, `pages.ts`, `progress.ts`, `stats.ts`. `reading-tracker.ts` joins them |
| `apps/web/src/corrections/` | `apply-corrections.ts`, `correct-block.ts`, `text-diff.ts`, `use-corrections.ts`, `correction-form.tsx`, `correction-review.tsx` |
| `apps/web/src/storage/` | `reading.ts`, `reading-notes.ts`, `reading-books.ts`, `sessions.ts`, `coverage.ts`, `corrections.ts` |
| `apps/web/src/notes/demo/` | Demo page with a mock book. Not in the product build |

## Use it

- `NotesPanel` takes the contract props, and optionally `onRestore` (no undo without it), `chapterOf`, `title` and `isKept` (false for a book that is not stored, so that the panel says that its notes end with the tab). Pass the state `unknown` while the text, or the page of an entry, is not ready.
- `NoteForm` takes `draft={{ bookId, annotationId }}` for a stored book, with `annotationId: null` for a new note. Without it, unfinished text is not kept. Pass the newest `note` and `color`, not those from when the form was opened. `onSave(value, change)` gives everything for a new note, and in `change` only what the reader changed, or null. Store `change` for an existing note, and close the form in `onSave`. Give each note its own `key`.
- `wordsOf(annotation)` in `note-items.ts` gives the words to show. The record of a bookmark ends after a number of letters, often inside a word, and only the display ends at a whole word. The JSON file has the stored quote.
- `useReadingSession({ bookId, isShown, pages, pageCount, chapters? })` returns `{ problem }`. `isShown` is false while another view covers the reader.
- `useCorrections(bookId, extracted)` returns the corrected `document`, `placed` by block id, `unplaced`, and `save`, `undo`, `restore`, `useHere`. `unfinished` are the wordings that were typed and not saved, `keepDraft` stores one. Always give it the extracted text, never a corrected one.
- `statusOf(details?.status, coverage)` and `progressOf(coverage)` in `progress/progress.ts` are the one meaning of finished and of percent.
- `useLiveField(stored, clean)` in `live-field.ts` is the rule for every form that changes a stored record, and `useUnfinished` in `unfinished-text.ts` keeps what is typed. Use both for a new form.
- Changes are announced as `annotations`, `corrections`, `correction-drafts` (not in the text yet) and `progress`, with `isDeleted` when the history was deleted. Listen with `onAnyChange`, because the reader stays open behind the other views.

**Search.** The index has to be built from `applyCorrections(extracted, corrections).document`. Rebuild it on a change of kind `corrections`. The number of corrections and the latest `updatedAt` together tell whether an index is out of date, because `updatedAt` always goes up, also with an undo. `sourceKey` in `storage/search-records.ts` does this. Block ids do not change, so only the passages of the corrected blocks differ.

**Preferences used.** `reading-time` holds `{ idleMinutes }`. `book:<id>:note:<annotation id or new>` holds unfinished text, `book:<id>:correction:drafts` the unfinished corrections, and `book:<id>:note:missing` the ids without a place. All of `book:<id>:` belongs to the book and goes with it.

## Export format `reader-notes`, version 1

UTF-8 JSON. Unknown fields should be ignored. A change that old readers cannot take gets a new version.

| Field | Meaning |
| --- | --- |
| `format`, `version`, `exportedAt` | `"reader-notes"`, `1`, ISO 8601 in UTC |
| `books[]` | `title`, `author` or null, `pageCount` or null, `sha256` of the PDF or null, `notes[]` in the order of the book |
| `notes[]` | `id`, `kind` (`highlight`, `note`, `bookmark`), `quote` (empty for a bookmark on a page without text), `note` or null, `color` (`yellow`, `green`, `blue`, `pink`) or null, `page` counted from 1 or null, `createdAt`, `updatedAt`, `locator` |
| `locator` | As in [DATA_MODEL.md](../DATA_MODEL.md) and `document/model.ts`. `source[].pageIndex` counts from 0. Boxes are `[left, top, right, bottom]` from 0 to 1 on the unrotated page |

## Tests

```sh
pnpm exec vitest run apps/web/src/notes apps/web/src/progress apps/web/src/corrections
READER_OUT_DIR=dist-notes pnpm build
READER_OUT_DIR=dist-notes E2E_PORT=4235 npx playwright test tests/notes.spec.ts tests/progress.spec.ts tests/unfinished-corrections.spec.ts --workers=2
node apps/web/src/notes/demo/serve.ts 4235      # the demo page, #notes, #stats or #reader/<id of a stored book>
```

`tests/notes-demo.ts` seeds the database of the demo page. Times in `progress.spec.ts` name their offset, because Node reads them in the time zone of the machine and the browser runs in Berlin.
