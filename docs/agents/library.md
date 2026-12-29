# Library and app shell agent

**Role** `library`
**Scope** P01, P11, P17 and P21 in M5. Decisions in [ADR 0013](../adr/0013-library.md).
**Status** Works in Chromium. Not tried in Firefox or Safari.

## Files

| Path | Content |
| --- | --- |
| `apps/web/src/shell/` | `shell.tsx` (menu, views, titles), `error-boundary.tsx`, `icons.tsx` |
| `apps/web/src/app-name.ts` | The name of the app. Only the title in `index.html` repeats it |
| `apps/web/src/theme.ts`, `route.ts`, `style.css` | Light and dark, addresses, design tokens and common controls |
| `apps/web/src/library/` | The list, adding, details, collections and tags, work on closed books |
| `apps/web/src/storage/` | `details.ts`, `collections.ts`, `library-list.ts`, `attempts.ts`, `export-original.ts`, `text-quality.ts`, `storage-use.tsx` |

## Use it

- `bookHash(id)` opens a book, `detailsHash(id)` shows its details. The shell sets `document.title`, nobody else does.
- `titleOf(book, details)` and `authorOf(details)` are the only way to name a book. The file name is the last choice.
- `markOpened(id)` once for each opening. The order "Recently read" needs it.
- `useTheme()` gives `{ choice, resolved, setChoice }`.
- `say`, `sayProblem` and `sayFailure` in `library/notice.tsx` show one short message above every view. It is a live region.
- `PreparationSetting` is the switch for the background work, used in the library and in the settings. It shows a choice at once, and takes it back with a message when it cannot be stored.
- `addFiles(files)` adds PDFs from anywhere. `useImportQueue()` gives the state of each file.
- The library is the only place where books are added and listed. `#reader` without a book leads here. What the last visit left unfinished is said once by `recovery-notice.tsx`.
- The names of files that wait to be added are kept in the store `drafts` until their turn is over (`storage/waiting-files.ts`). When the tab is closed before, the next start says once which files are missing (`missed-notice.tsx`). The names are private: they are in no address, log, message or backup, and they go when the library is replaced or its database is deleted.
- `useBackground()` says which text is prepared, by any tab, and whether the work waits. `prepareNow(id)` asks for one book, and works from every tab.
- `holdShared(readingLock)` and `holdShared(addingLock)` in `storage/locks.ts` make the background work of all tabs wait until the returned function is called.
- `list-place.ts` brings somebody back to the book in the list. Call `leaveDeleted(id)` before leaving the details of a deleted book.
- Changes are announced as `library` (books and files), `details` (details, collections, tags, switch) and `preparing` (the state of the work, not stored). `prepare` asks for a text. `setting` is about one record of `preferences`, `index` says that a search index was finished, or that all were deleted. `onAnyChange` hears this tab and the others.
- An element with `data-view-focus` in the reader takes the focus when the reader comes back.

**The offer of the tour** (`onboarding/tour-invite.tsx`) is in `library-view.tsx` directly before the import panel. It must stay outside of everything that appears or goes with the first book, because an open tour is part of it.

**Adding a view.** Add it to `views` in `shell.tsx` with a lazy import, and to `menu` if people should find it there.

**Adding a store for books.** Add it to `allBookStores` in `library-db.ts`, or its records outlive the book. If the reader would miss them, count them in `countContents`, so that the question before deleting names them.

**Changing the title rules.** Every rule in `clean-metadata.ts` has an example in its test. A new rule needs one title it must drop and one real title that looks like it and must stay.

## Preferences used

`library-view` (order, filters, covers or list, shared by all tabs), `preparation` (`{ isOn }`), `background-details`, `background-text` and `background-index` (attempts that may have ended the app). What was left running when the tab was closed is in `localStorage` as `reader-left-work`. The theme is there as `reader-theme`.

## Tests

```sh
pnpm exec vitest run apps/web/src/library apps/web/src/route.test.ts
READER_OUT_DIR=dist-library pnpm build
READER_OUT_DIR=dist-library E2E_PORT=4234 npx playwright test tests/library.spec.ts tests/two-tabs.spec.ts --workers=2
READER_OUT_DIR=dist-library E2E_PORT=4234 npx playwright test tests/storage.spec.ts tests/browser.spec.ts --workers=2
```

`tests/library-page.ts` holds what other tests need to use the library. The app looks after its storage on every view. A test that prepares files or records by hand should do it on a page without the app, such as `/licenses/THIRD-PARTY.txt`.

## Not proven

- Firefox, Safari and real phones. Dropping files and `content-visibility` differ most there.
- A library with 1,000 real PDFs. The test uses 1,000 records without files or covers.
- Hours of background work on a phone, its heat and its battery.
- That the browser really keeps an open book in memory while it is behind other apps on a phone.
