# Original view agent

**Role** `original`
**Scope** The original pages of a PDF in the reader (P02, P04, P09, P10, P21 in M4). Decision in [ADR 0012](../adr/0012-original-view.md).
**Status** Connected to the reader in `reflow/book-shell.tsx`. A page with more than 1,000 nested states is not drawn (`draw-limit.ts`) and says so.

**Owned paths** `apps/web/src/original/`, `tests/original.spec.ts`, this file and ADR 0012.

## Interface

`OriginalView` in `original/original-view.tsx`. All props with their meaning are in `original/types.ts`. What is easy to get wrong:

| Prop | Note |
| --- | --- |
| `pageIndex`, `onPage` | A change of `pageIndex` that did not come from `onPage` is a jump. While scrolling `onPage` waits 150 ms. |
| `place` | Goes there whenever it is another object. Keep the same object while nothing should move. |
| `pageText(pageIndex)` | The stored page. Its recognized words make a scan selectable. A new function is asked again, so memoise it and change it when more pages are ready. |
| `document` | With it a selection also gets block ids of the book. Without it, it has the page, boxes and words. |
| `onSelection(locator, rect, byKeyboard)` | `byKeyboard` is true after Enter. The menu should then take the focus. |
| `highlights[].text`, `marks[].text` | With the words the box is fitted to them. Without, it is drawn as given. |
| `onTap` | A click or tap that did nothing else. A click on a highlight, a link or a button is none. |
| `onPagesShown(pages)` | Called when other pages are on screen, for the reading time. |
| `settings` | Only read at the start. `onSettings` tells about changes. |

The view fills its parent, which needs a height. In the reader its bars can lie over the pages (`reader-shell.css`). `use-viewport.ts` measures how much they cover and `layout.ts` adds as much empty room at both ends, see `rest` of `ViewLayout`. Bars beside the pages cover nothing.

### Search marks

`reflow/use-reading-mode.ts` makes `marks` and `place` from the result that was chosen in the search panel or in the search of all books. Notes and chapters only move there. `reflow/use-match-marks.ts` takes the marks away:

- when the search panel is closed or replaced by another one. On a phone it closes because a result was chosen, and then they stay.
- without the panel, when their page has left the screen.

Another place, or the book, also ends them. A match inside a picture marks the whole picture.

### For tests

- Several pages are mounted. Name the page: `getByRole('region', { name: 'Page 3', exact: true })`.
- `canvas[data-drawn]` has the name "Original page 3". The status says "Original page 3 of 10", or "Original pages 2 and 3 of 10".
- The scroll area has `data-view-focus`.

## Files

| File | Task |
| --- | --- |
| `original-view.tsx` | Puts everything together, keys, links, what is reported |
| `layout.ts`, `use-viewport.ts`, `page-sizes.ts` | Where pages are, the anchor, zoom and jumps, measuring pages |
| `use-drawing.ts`, `draw-page.ts`, `render-queue.ts` | Canvases, their limits, the order of drawing |
| `text-layer.ts`, `stored-text.ts` | Text of the file or of a scan over the picture |
| `page-text.ts`, `page-locator.ts` | Boxes of words, locators, fitting a box from the book |
| `use-text-selection.ts`, `drag-guard.ts` | Selecting with mouse, touch and keyboard |
| `use-gestures.ts` | Ctrl and wheel, pinch, swipe |
| `links.ts`, `link-card.tsx`, `thumbnails.tsx`, `view-tools.tsx`, `page-bar.tsx` | Links, previews and the two bars |
| `demo/` | Demo page with every prop connected |

## Keys

Left and Right turn pages, unless the page is wider than the view. Home and End go to the first and last page. `+`, `-` and `0` zoom, `0` is automatic. Enter starts selecting words: arrows move, Shift and arrows extend, Enter opens the menu, Escape ends it. Ctrl+A selects the words of the current page.

## Measurements

2026-12-27, Windows 10 Pro 19045, Playwright headless, window of 1280 by 800, device scale 1, no other browser running. Files from `scripts/large-pdf.mjs`, opened on the demo page, so storage and text extraction are not included. A jump ends when the page is drawn. Memory is the private memory of the process of the page.

| File | Browser | Jumps | First page | Jump: median / p95 / slowest | Frame while scrolling: median / slowest | Memory before / highest |
| --- | --- | --- | --- | --- | --- | --- |
| `pages`, 1,000 pages, 2.9 MB | Chromium | 40 | 1.1 s | 176 / 238 / 312 ms | 17 / 30 ms | 24 / 146 MiB |
| `combined`, 1,000 pages, 252 MB | Chromium | 150 | 0.9 s | 141 / 271 / 314 ms | 17 / 26 ms | 27 / 451 MiB |
| `size`, 50 pages, 250 MB | Chromium | 150 | 0.9 s | 153 / 254 / 363 ms | 17 / 36 ms | 30 / 479 MiB |
| `combined` | Firefox | 40 | 1.0 s | 205 / 358 / 389 ms | 17 / 21 ms | 315 / 395 MiB |
| `combined` | WebKit | 150 | 5.0 s | 637 / 1942 / 3018 ms | 170 / 352 ms | 278 / 849 MiB |
| `combined`, second run | WebKit | 150 | 5.5 s | 612 / 1829 / 2831 ms | 156 / 486 ms | 277 / 850 MiB |

All canvases together had 2.2 million pixels each time they were counted, about 9 MB. The rest of the memory is mostly the ranges of the file that PDF.js keeps.

**WebKit and the 252 MB file.** The two runs above did not crash. An earlier run crashed during the jumps, while other browsers were running and little memory was free. Before this view, all five measurements in [storage](storage.md) crashed, but those also stored the file and extracted its text. So the bounded canvases may help, and it is not proven that they are the reason.

**With other browsers running** jumps took up to about five times as long. In 6 of 12 earlier Chromium runs with `pages` or `size` one frame took 2 to 7 seconds. One of them was looked at more closely: no long task was reported and timers went on, so the script of the page was not busy. The cause is unknown. It did not happen in the runs of the table.

## Failed or changed

- `reader.cancel()` without an `Error` does nothing in PDF.js. The worker went on reading text that nobody needed, and Firefox reported errors.
- `pdf.getPage` on a closed file throws at once instead of rejecting. In a cleanup of an effect that took the whole view down.
- Without `user-select: none` on the text layer, a drag from the margin selects everything above it. With it, it selects nothing. `drag-guard.ts` now starts such a drag itself.
- Zooming around the pointer drifted sideways while a narrow page stood in the middle. The point from the start of the movement is kept for the steps that follow.
- `Selection.toString()` is empty in Firefox after an input had the focus, although the words are selected and can be copied. The view does not use it, one test helper works around it.
- WebKit scrolls to an element a moment after it got the focus. A test that scrolls at once is taken back.
- In the demo page `change({ pdf: await open() })` lost the file now and then, because `change` was looked up before the wait. It looked like pages that were never drawn in WebKit.

- A page with 20,000 nested states kept the worker of PDF.js busy for one to more than two minutes in WebKit, 20 seconds in Chromium. The view answered all the time, but until then the page is empty. The WebKit test uses 5,000.

## Not proven

- WebKit on Windows has no private files and no Web Audio. Tests that look into the files or listen for the sound of a page are skipped there, and say so.
- Real phones, Safari, a touchpad pinch and screen readers. Pinch and swipe were only sent by Playwright in Chromium.
- WebKit tests with two workers at once. In one try a page did not even load within 30 s, on a busy machine.
- A limit for the memory of a long session. PDF.js keeps what it has read until the file is closed.
- Real scans with recognized words that lie at an angle. Only quarter turns are placed exactly.
- Right-to-left text: a box from the book is not fitted to its words there.

Weak spots:

- Until the letters of a page are known, boxes are estimated from the stand-in font.
- A selection over more than 12 pages gives no locator, so it cannot be marked.
- In the layout with two pages the first page always stands alone.
- Turning a page has no animation here.

## Checks

```sh
pnpm exec vitest run apps/web/src/original
pnpm exec playwright test tests/original.spec.ts
```

The browser tests build the demo page by themselves, which takes a while. For many runs build once and name the folder. Without the first line the tests in the real reader are skipped:

```sh
READER_OUT_DIR=dist-original pnpm build
node apps/web/src/original/demo/serve.ts build apps/web/dist-original
READER_OUT_DIR=dist-original E2E_PORT=4233 pnpm exec playwright test tests/original.spec.ts
```
