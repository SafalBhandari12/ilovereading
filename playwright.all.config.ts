import { defineConfig, devices } from '@playwright/test';
import base from './playwright.config';

/**
 * The core journeys in the engines of Firefox and Safari. Chromium stays the default of "pnpm test:e2e".
 *   npx playwright test --config playwright.all.config.ts --project firefox
 * What is known to fail, and why, is in docs/agents/hardening.md. Playwright's WebKit is not Safari: on Windows it
 * has no private file system and no Web Audio, and nothing here replaces a real iPhone.
 */
/**
 * What a reader does on a normal day. Playwright's WebKit is slow on Windows, so it runs only these. The backup is
 * not among them, because its tests write records that this WebKit refuses. Chromium's run restores one in WebKit.
 */
const core = new RegExp([
  'adds many files', 'gives back the PDF byte for byte', 'deletes a book with everything', 'searches without caring about accents', 'another tab sees every change',
  'explains a browser that cannot store books', 'a reload comes back to the open book', 'highlights survive a reload', 'interrupted preparation goes on',
  'a text that is ready at once opens by itself', 'the original is read while', 'a mouse highlight survives', 'text can be selected, highlighted and removed with the keyboard alone',
  'the reading position is an anchor', 'page turns can be cancelled', 'swipes turn pages', 'reads scanned pages with OCR', 'copying says what happened', 'draws tick boxes',
  'the contents show where', 'a found word is shown', 'a selection becomes a highlight', 'a word can be looked up', 'a scene leaves room', 'full screen is left',
  'gives a place that the book knows', 'stops at the words under the pointer', 'a highlight made', 'fits a small phone', 'changes a note and its colour', 'exports one book',
  'builds the index', 'shows definitions by part', 'saves the dictionary first', 'an open book keeps its place', 'the menu leads to every view', 'the colours follow',
  'a draft stays on the device', 'the public form opens only', 'runs no script', 'names of files cannot', 'false-count', 'packed-picture', 'is not a picture is refused', 'a scene takes no page',
].join('|'));

export default defineConfig({
  ...base,
  // Both engines prepare a book more slowly than Chromium on the same machine.
  timeout: 90_000,
  expect: { timeout: 15_000 },
  testMatch: ['library.spec.ts', 'reflow.spec.ts', 'reader-shell.spec.ts', 'persistence.spec.ts', 'original.spec.ts', 'notes.spec.ts', 'search.spec.ts', 'dictionary.spec.ts', 'browser.spec.ts', 'feedback.spec.ts', 'security.spec.ts', 'backup.spec.ts'],
  projects: [
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
    // One pixel for each pixel, as in the other engines. The tests measure drawn letters.
    { name: 'webkit', use: { ...devices['Desktop Safari'], deviceScaleFactor: 1 }, grep: core },
  ],
});
