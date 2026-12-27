# Offline agent

**Role** `backup` (offline part)
**Scope** P05, P16 and P23 in M7: guided setup, repair, updates, install. Decision in [ADR 0004](../adr/0004-offline-lab-cache.md).

## Files

| Path | Content |
| --- | --- |
| `apps/web/build/offline-bundle.ts` | After a build: page names, list of files with hashes, worker, build id and sizes in a meta tag |
| `apps/web/build/offline-worker.js` | The service worker, plain JavaScript |
| `apps/web/build/pdf-assets.ts`, `notices.ts`, `landing.ts` | Files of PDF.js, licences, landing page while developing |
| `offline/worker-client.ts` | Asks the worker and waits for its answer |
| `offline/open-tabs.ts` | Locks: which version a page needs, what a restart would interrupt |
| `offline/offline-status.ts` | `useOfflineStatus()`: one state for all parts of the page, and the actions |
| `offline/offline-section.tsx` | Setup, updates and install for the settings page, default export |
| `offline/offline-chip.tsx` | `OfflineChip`, the small link in the menu |
| `offline/install-app.ts` | The browser's offer to install |

`offline-setup.tsx` only passes the section on for the device page.

## Contract

`useOfflineStatus()` returns `state` (`unsupported`, `needed`, `saving`, `ready`, `damaged`, `update`), `bytes`, `total`, and more for the section: `isChecking`, `isPaused`, `isPausing`, `problem`, `isDamaged`, `last`, `update`. Actions: `save()`, `pause()`, `lookForUpdate()`, `restart(isAnyway?)`.

**`OfflineChip` is at the end of the menu in the shell, on every view.** Keep it there. The first part that uses the hook takes the lock that names the version of the page, listens for updates and hears about a restart in another tab. A page without it does not reload with the others. On phones the menu bar has no room, so the chip is hidden there by its own CSS and still does its work. As a safety net the worker deletes no older version while it sees a page of the app without that lock.

Messages to the worker are `{ type, build? }` with a port for the answer. The port gets `{ doneBytes }` on the way and then one object with `state`.

| `type` | Does | `state` of the answer |
| --- | --- | --- |
| `offline:check` | Hashes every file | `ready`, `damaged`, `started`, `empty` |
| `offline:save` | Saves what is missing, for at most a minute | `ready`, `more`, `paused`, `failed` with `reason` |
| `offline:pause` | Stops saving | `paused` |
| `offline:version` | Says which build it is, `isSaved`, `isStarted` | `known` |
| `offline:start` | Begins to answer for new pages | `started`, `failed` |

`build` is the version of the page that asks. A newer worker then checks or repairs that one instead of its own. The worker sends `{ type: 'offline:update', phase: 'downloading' | 'started' }` to all pages. The lock `reader-update` lets one tab at a time drive an update.

A new kind of work that a restart must not interrupt needs a Web Lock and a line in `findBlockers`.

**A new form that keeps what is typed until a button is pressed** needs `data-unsaved={...}` on its `<form>`, true while it differs from what is stored. `open-tabs.ts` looks for that, for text in a `textarea` and for a typed password. Searches, page numbers and controls that save at once need nothing. A book that is read without storing it marks the page with `data-temporary-book` (`reader-panel.tsx`).

**Every published version must write the marks `/__saved`, `/__started` and `/__older`.** A cache without them is not a saved version. See ADR 0004.

## Host

- `/app` and everything below it without a file ending gives `app.html` (or `index.html` when there is no landing page) with status 200. Other unknown addresses give `404.html` with status 404. The worker does not save that page.
- Pages at their short address: `/help`, not `/help.html`. A redirect from the long one is fine.
- Files must arrive as they were built. Nothing may be added to the HTML.
- `reader-lab-sw.js` must not be cached for long. The browser asks for it without its cache in any case.

`scripts/serve.mjs` does all of this for tests.

## Try it

```sh
READER_OUT_DIR=dist-backup pnpm build
READER_OUT_DIR=dist-backup E2E_PORT=4237 npx playwright test tests/offline-lab.spec.ts tests/offline-worker.spec.ts --workers=2
```

The update tests make two real builds and swap them on a server that can lose its connection in the middle. `offline-worker.spec.ts` runs the real worker with a small made-up app in Chromium, Firefox and WebKit, each with a profile on the disk. It cuts an update off twice and counts what is downloaded.
