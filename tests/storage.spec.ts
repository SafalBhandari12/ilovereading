import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from '@playwright/test';
import type { CDPSession, Page } from '@playwright/test';
import { build } from 'vite';
import type { HarnessRequest } from '../apps/web/src/storage/testing/harness-worker';
import type { StoredBook } from '../apps/web/src/storage/library-db';
import {
  announcement, bookNamed, books, chooser, closeBook, fixture, openStorage, original, originalStatus, privateFiles, records, savedPages, showBook, stage, changeRecords,
} from './reader-page';

type LargePdf = { path: string; bytes: number; sha256: string };
// The generator is plain JavaScript shared with the measurement script.
const generator: {
  writeLargePdf(path: string, options: { pageCount: number; imageSide: number }): Promise<LargePdf>;
} = await import(new URL('../scripts/large-pdf.mjs', import.meta.url).href);

const small = fixture('single-column.pdf');
const smallText = 'Rain softened the path to the old bridge.';
let directory: string;
/** Long enough to be interrupted in the middle of copying. */
let large: LargePdf;
let harness: string;

test.beforeAll(async () => {
  test.setTimeout(90_000);
  directory = await mkdtemp(join(tmpdir(), 'rs-'));
  large = await generator.writeLargePdf(join(directory, 'large.pdf'), { pageCount: 40, imageSide: 1290 });
  const bundle = await build({
    configFile: false,
    logLevel: 'error',
    build: {
      write: false,
      rolldownOptions: {
        input: fileURLToPath(new URL('../apps/web/src/storage/testing/harness-worker.ts', import.meta.url)),
        output: { format: 'iife' },
      },
    },
  });
  const [output] = Array.isArray(bundle) ? bundle : [bundle];
  const chunk = output && 'output' in output ? output.output[0] : undefined;
  if (chunk?.type !== 'chunk') throw new Error('The storage harness did not build.');
  harness = chunk.code;
});

test.afterAll(async () => {
  if (directory) await rm(directory, { recursive: true, force: true, maxRetries: 5 });
});

function askHarness(page: Page, request: HarnessRequest) {
  return page.evaluate(async ({ code, request }) => {
    const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
    const worker = new Worker(url);
    try {
      return await new Promise<unknown>((resolve, reject) => {
        worker.onmessage = ({ data }) => resolve(data);
        worker.onerror = ({ message }) => reject(new Error(message));
        worker.postMessage(request);
      });
    } finally {
      worker.terminate();
      URL.revokeObjectURL(url);
    }
  }, { code: harness, request });
}

async function changeStoredFile(page: Page, change: 'remove' | 'truncate' | 'flip') {
  await page.evaluate(async (change) => {
    const root = await navigator.storage.getDirectory();
    const directory = await root.getDirectoryHandle('reader-files');
    const entries = (directory as unknown as { values(): AsyncIterable<FileSystemFileHandle> }).values();
    for await (const handle of entries) {
      if (change === 'remove') {
        await directory.removeEntry(handle.name);
        continue;
      }
      const middle = Math.floor((await handle.getFile()).size / 2);
      const writer = await handle.createWritable({ keepExistingData: true });
      if (change === 'truncate') await writer.truncate(middle);
      else await writer.write({ type: 'write', position: middle, data: new Uint8Array([0]) });
      await writer.close();
    }
  }, change);
}

async function importFile(page: Page, path: string, name: string) {
  await chooser(page).setInputFiles(path);
  await expect(announcement(page, `Added ${name}.`)).toBeVisible({ timeout: 60_000 });
  // The pages are counted when the book opens.
  await expect.poll(async () => (await records<StoredBook>(page, 'books')).every(({ pageCount }) => pageCount !== null)).toBe(true);
  await closeBook(page);
}

/** Opens the only stored book and waits for its text. */
async function readStored(page: Page) {
  await books(page).getByRole('button', { name: 'Open' }).click();
  await showBook(page);
  await expect(stage(page)).toContainText(smallText);
}

/** A page of the original that is really drawn. */
const drawnPage = (page: Page, number: number) => original(page).locator(`canvas[data-drawn][aria-label="Original page ${number}"]`);

/** Resolves while bytes are still being copied. */
async function startLargeImport(page: Page) {
  await chooser(page).setInputFiles(large.path);
  await page.waitForFunction(() => (
    (document.querySelector<HTMLProgressElement>('progress[aria-label="Copy progress"]')?.value ?? 0) > 1
  ));
}

test.describe.configure({ timeout: 90_000 });

for (const kind of ['opfs', 'indexeddb'] as const) {
  test(`the ${kind} store meets the shared contract`, async ({ page }) => {
    await page.goto('/app');
    const results = await askHarness(page, { type: 'contract', kind });
    expect(results).toMatchObject({ 'hides a staged file until it is committed': 'passed' });
    expect(new Set(Object.values(results as Record<string, string>))).toEqual(new Set(['passed']));
  });
}

test('keeps an imported PDF across a browser restart', async ({ playwright, browserName, baseURL }, testInfo) => {
  const profile = await mkdtemp(join(tmpdir(), 'rp-'));
  const launch = () => playwright[browserName].launchPersistentContext(profile, {
    ...(testInfo.project.use.launchOptions ?? {}),
    ...(baseURL ? { baseURL } : {}),
  });
  try {
    const first = await launch();
    const page = await first.newPage();
    await openStorage(page);
    await importFile(page, large.path, 'large.pdf');
    await expect(books(page)).toContainText('40 pages');
    expect(await privateFiles(page)).toEqual([
      { name: expect.stringMatching(/^[0-9a-f-]{36}$/), size: large.bytes },
    ]);
    await first.close();

    const second = await launch();
    const reopened = await second.newPage();
    await openStorage(reopened);
    await expect(books(reopened)).toContainText('large.pdf');
    await books(reopened).getByRole('button', { name: 'Open' }).click();
    await expect(drawnPage(reopened, 1)).toBeVisible({ timeout: 20_000 });
    await reopened.getByRole('spinbutton', { name: 'Page' }).fill('37');
    await reopened.getByRole('button', { name: 'Go' }).click();
    await expect(originalStatus(reopened)).toHaveText('Original page 37 of 40');
    await expect(drawnPage(reopened, 37)).toBeVisible({ timeout: 20_000 });
    await second.close();
  } finally {
    await rm(profile, { recursive: true, force: true, maxRetries: 5 }).catch(() => undefined);
  }
});

test('works on the IndexedDB fallback when private files are unavailable', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(StorageManager.prototype, 'getDirectory', {
      value: () => Promise.reject(new DOMException('Blocked', 'SecurityError')),
    });
  });
  await openStorage(page);
  await importFile(page, small, 'single-column.pdf');
  await page.reload();
  await readStored(page);
  expect(await page.evaluate(async () => {
    const open = indexedDB.open('reader-file-chunks');
    await new Promise((resolve) => { open.onsuccess = resolve; });
    const transaction = open.result.transaction('files');
    const count = transaction.objectStore('files').count();
    await new Promise((resolve) => { transaction.oncomplete = resolve; });
    open.result.close();
    return count.result;
  })).toBe(1);
});

test('removes the partial copy after a tab is closed in the middle of copying', async ({ page, context }) => {
  await openStorage(page);
  await startLargeImport(page);
  await page.close();

  const reopened = await context.newPage();
  await reopened.goto('/app');
  expect(await privateFiles(reopened)).toEqual([
    { name: expect.stringMatching(/\.staged$/), size: expect.any(Number) },
  ]);
  // Until the closed tab has let go of its lock, its copy counts as still being made.
  await expect.poll(() => reopened.evaluate(async () => (await navigator.locks.query()).held?.length), { timeout: 20_000 }).toBe(0);

  await openStorage(reopened);
  await expect(announcement(reopened, 'Adding large.pdf was interrupted')).toBeVisible();
  await expect(reopened.getByText('No books are stored yet.')).toBeVisible();
  expect(await privateFiles(reopened)).toEqual([]);

  await importFile(reopened, large.path, 'large.pdf');
  await expect(books(reopened)).toHaveCount(1);
  await expect(announcement(reopened, 'was interrupted')).toHaveCount(0);
});

test('leaves a copy alone while another tab is still making it', async ({ page, context }) => {
  await openStorage(page);
  const other = await context.newPage();
  await other.goto('/app');
  await startLargeImport(page);
  await openStorage(other);
  await expect(announcement(other, 'interrupted')).toHaveCount(0);
  await expect(announcement(page, 'Added large.pdf.')).toBeVisible({ timeout: 60_000 });
  await expect(books(other)).toContainText('large.pdf');
});

for (const at of ['verified', 'file-published'] as const) {
  test(`finishes an import that stopped at its last step, ${at}`, async ({ page }) => {
    await page.goto('/app');
    const bytes = new Uint8Array(await readFile(small));
    expect(await askHarness(page, { type: 'crash', at, name: 'late.pdf', bytes })).toBeUndefined();
    await openStorage(page);
    await expect(announcement(page, 'Adding late.pdf was interrupted at the last step.')).toBeVisible();
    await readStored(page);
  });
}

for (const after of ['stat', 'read'] as const) {
  test(`keeps the new copy when the stored one is deleted during its ${after} check`, async ({ page }) => {
    await openStorage(page);
    await importFile(page, small, 'single-column.pdf');
    const bytes = new Uint8Array(await readFile(small));
    expect(await askHarness(page, { type: 'delete-during-import', name: 'again.pdf', bytes, after })).toBe('added');
    await page.reload();
    await expect(books(page)).toHaveCount(1);
    await expect(books(page)).toContainText('again.pdf');
    await readStored(page);
    expect(await privateFiles(page)).toHaveLength(1);
  });
}

test('removes a file that has no journal entry', async ({ page }) => {
  await page.goto('/app');
  const bytes = new Uint8Array(await readFile(small));
  await askHarness(page, { type: 'crash', at: 'no-journal', name: 'orphan.pdf', bytes });
  expect(await privateFiles(page)).toHaveLength(1);
  await openStorage(page);
  expect(await privateFiles(page)).toEqual([]);
});

test('cancels a copy without leaving anything behind', async ({ page }) => {
  await openStorage(page);
  await startLargeImport(page);
  await page.getByRole('button', { name: 'Cancel import' }).click();
  await expect(announcement(page, 'Cancelled. large.pdf was not added.')).toBeVisible();
  await expect(books(page)).toHaveCount(0);
  expect(await privateFiles(page)).toEqual([]);
});

test('recognizes an exact duplicate under another name', async ({ page }) => {
  await openStorage(page);
  await importFile(page, small, 'single-column.pdf');
  await chooser(page).setInputFiles({
    name: 'renamed.pdf', mimeType: 'application/pdf', buffer: await readFile(small),
  });
  await expect(announcement(page, 'already stored as single-column.pdf')).toBeVisible();
  // The stored book opens, under its own name.
  await showBook(page);
  await expect(page.getByRole('heading', { name: 'single-column', exact: true })).toBeVisible();
  await closeBook(page);
  await expect(books(page)).toHaveCount(1);
  expect(await privateFiles(page)).toHaveLength(1);
});

test('keeps one book when two tabs import the same PDF at once', async ({ page, context }) => {
  const other = await context.newPage();
  await Promise.all([openStorage(page), openStorage(other)]);
  await Promise.all([page, other].map((tab) => chooser(tab).setInputFiles(large.path)));
  const outcome = /^Added large\.pdf\.$|already stored as large\.pdf/;
  await expect(announcement(page, outcome)).toBeVisible({ timeout: 60_000 });
  await expect(announcement(other, outcome)).toBeVisible({ timeout: 60_000 });
  await Promise.all([closeBook(page), closeBook(other)]);
  await expect(books(page)).toHaveCount(1);
  await expect(books(other)).toHaveCount(1);
  expect(await privateFiles(page)).toEqual([
    { name: expect.stringMatching(/^[0-9a-f-]{36}$/), size: large.bytes },
  ]);
  await page.getByRole('button', { name: 'Check file' }).click();
  await expect(announcement(page, 'matches the original')).toBeVisible({ timeout: 30_000 });
});

for (const { change, notice } of [
  { change: 'remove', notice: 'The stored copy of single-column.pdf is gone.' },
  { change: 'truncate', notice: 'The stored copy of single-column.pdf is damaged.' },
] as const) {
  test(`reports and repairs a stored file after ${change}`, async ({ page }) => {
    await openStorage(page);
    await importFile(page, small, 'single-column.pdf');
    await changeStoredFile(page, change);
    await page.reload();
    await expect(books(page)).toContainText(notice);
    await expect(books(page).getByRole('button', { name: 'Open' })).toHaveCount(0);

    await chooser(page).setInputFiles(small);
    await expect(announcement(page, 'Repaired the stored copy of single-column.pdf. Its text is read again.')).toBeVisible();
    await showBook(page);
    await expect(stage(page)).toContainText(smallText);
    expect(await privateFiles(page)).toHaveLength(1);
  });
}

test('finds changed bytes with a full check', async ({ page }) => {
  await openStorage(page);
  await importFile(page, small, 'single-column.pdf');
  await changeStoredFile(page, 'flip');
  await page.getByRole('button', { name: 'Check file' }).click();
  await expect(books(page).getByRole('alert')).toContainText('The stored copy of single-column.pdf is damaged.');
  await page.reload();
  await expect(books(page)).toContainText('The stored copy of single-column.pdf is damaged.');
});

test('replaces a damaged stored copy when the same PDF is added again', async ({ page }) => {
  await openStorage(page);
  await importFile(page, small, 'single-column.pdf');
  // The size stays the same and nothing has noticed the damage yet.
  await changeStoredFile(page, 'flip');
  await chooser(page).setInputFiles(small);
  await expect(announcement(page, 'Repaired the stored copy of single-column.pdf.')).toBeVisible();
  await showBook(page);
  await closeBook(page);
  await page.getByRole('button', { name: 'Check file' }).click();
  await expect(announcement(page, 'single-column.pdf matches the original.')).toBeVisible();
  await expect(books(page)).toHaveCount(1);
  await expect(books(page)).toContainText('2 pages');
  await expect(books(page).getByRole('button', { name: 'Open' })).toBeVisible();
  expect(await privateFiles(page)).toHaveLength(1);
});

test('forgets what it found out about a damaged copy once that is repaired', async ({ page }) => {
  await openStorage(page);
  await importFile(page, small, 'single-column.pdf');
  await expect(books(page)).toContainText('2 pages');
  await changeStoredFile(page, 'flip');
  // As opening it leaves it when PDF.js meets the damage.
  await changeRecords(page, 'books', { problem: 'unreadable-pdf', pageCount: null });
  await page.reload();
  await expect(books(page)).toContainText('single-column.pdf is damaged or not a real PDF. Add another copy, or delete it.');
  await expect(books(page).getByRole('button')).toHaveText(['Try again', 'Check file', 'Delete']);
  await chooser(page).setInputFiles(small);
  await expect(announcement(page, 'Repaired the stored copy of single-column.pdf.')).toBeVisible();
  await showBook(page);
  await closeBook(page);
  await expect(books(page)).toContainText('2 pages');
  await expect(books(page)).not.toContainText('damaged');
  await expect(books(page).getByRole('button', { name: 'Open' })).toBeVisible();
});

test('replaces the text of a damaged copy when that is repaired', async ({ page }) => {
  await openStorage(page);
  await chooser(page).setInputFiles(small);
  await showBook(page);
  await closeBook(page);
  const pages = await savedPages(page);
  expect(pages).toHaveLength(2);
  // What a damaged copy leaves behind: wrong text, and a page that could not be read.
  const [first] = pages;
  await changeRecords(page, 'pages', { page: { ...first!.page, runs: [] } });
  await changeStoredFile(page, 'flip');
  await page.reload();
  await chooser(page).setInputFiles(small);
  await expect(announcement(page, 'Repaired the stored copy of single-column.pdf. Its text is read again.')).toBeVisible();
  await showBook(page);
  await expect(stage(page)).toContainText(smallText);
  expect(await savedPages(page)).toEqual(pages);
});

test('explains files that cannot be opened in their own rows and offers only what works', async ({ page }) => {
  await openStorage(page);
  await importFile(page, small, 'single-column.pdf');
  await chooser(page).setInputFiles(fixture('corrupt.pdf'));
  await expect(page.getByRole('alert')).toHaveText('This PDF is damaged or incomplete, so it could not be opened. Try another copy of the file.');
  await closeBook(page);
  await chooser(page).setInputFiles(fixture('password.pdf'));
  await page.getByRole('form', { name: 'password.pdf needs a password' }).getByRole('button', { name: 'Cancel' }).click();
  const corrupt = bookNamed(page, 'corrupt.pdf');
  const locked = bookNamed(page, 'password.pdf');
  const check = async () => {
    await expect(corrupt).toContainText('corrupt.pdf is damaged or not a real PDF. Add another copy, or delete it.');
    await expect(corrupt.getByRole('button')).toHaveText(['Try again', 'Check file', 'Delete']);
    await expect(locked).toContainText('Asks for its password each time you open it.');
    await expect(locked.getByRole('button')).toHaveText(['Open', 'Check file', 'Delete']);
    await expect(bookNamed(page, 'single-column.pdf').getByRole('button')).toHaveText(['Open', 'Check file', 'Delete']);
  };
  await check();
  await page.reload();
  await check();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('explains a file that disappears while it is open', async ({ page }) => {
  await openStorage(page);
  await importFile(page, large.path, 'large.pdf');
  await books(page).getByRole('button', { name: 'Open' }).click();
  await expect(drawnPage(page, 1)).toBeVisible();
  // The pages in reach were read ahead by the preparation of the text.
  await changeStoredFile(page, 'remove');
  await page.getByRole('spinbutton', { name: 'Page' }).fill('39');
  await page.getByRole('button', { name: 'Go' }).click();
  await expect(page.getByRole('alert')).toContainText('The stored copy of large.pdf is gone.');
});

test('deletes a stored file only after confirmation', async ({ page }) => {
  await openStorage(page);
  await importFile(page, small, 'single-column.pdf');
  await page.getByRole('button', { name: 'Delete' }).click();
  const dialog = page.getByRole('dialog', { name: 'Delete this book?' });
  await dialog.getByRole('button', { name: 'Keep book' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(books(page)).toHaveCount(1);

  await page.getByRole('button', { name: 'Delete' }).click();
  await dialog.getByRole('button', { name: 'Delete book' }).click();
  await expect(announcement(page, 'Deleted single-column.pdf.')).toBeVisible();
  expect(await privateFiles(page)).toEqual([]);
  await page.reload();
  await expect(page.getByText('No books are stored yet.')).toBeVisible();
});

test('rejects files that are empty or not PDFs before copying', async ({ page }) => {
  await openStorage(page);
  await chooser(page).setInputFiles({ name: 'notes.pdf', mimeType: 'application/pdf', buffer: Buffer.from('Text.') });
  await expect(page.getByRole('alert')).toHaveText('notes.pdf is not a PDF.');
  await chooser(page).setInputFiles({ name: 'empty.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(0) });
  await expect(page.getByRole('alert')).toHaveText('empty.pdf is empty.');
  expect(await privateFiles(page)).toEqual([]);
});

test('shows a file name without its invisible characters', async ({ page }) => {
  await openStorage(page);
  // Shown as it is, U+202E would make this look like “invoice-exe.pdf”.
  const name = 'invoice-\u202efdp.exe\u0007.pdf';
  await chooser(page).setInputFiles({ name, mimeType: 'application/pdf', buffer: await readFile(small) });
  await expect(announcement(page, 'Added invoice-fdp.exe.pdf.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'invoice-fdp.exe', exact: true })).toBeVisible();
  await expect(page.locator('body')).not.toContainText('\u202e');
  expect(await page.locator('body').textContent()).not.toContain('\u0007');
  await closeBook(page);
  await expect(page.getByRole('heading', { name: 'invoice-fdp.exe.pdf', exact: true })).toBeVisible();
  const shown = await page.locator('body').textContent();
  for (const hidden of ['\u202e', '\u0007']) expect(shown).not.toContain(hidden);
});

function limitQuota(session: CDPSession, page: Page, quotaSize: number) {
  return session.send('Storage.overrideQuotaForOrigin', { origin: new URL(page.url()).origin, quotaSize });
}

test('refuses a file larger than the space left', async ({ page, context }) => {
  await openStorage(page);
  await limitQuota(await context.newCDPSession(page), page, 50_000_000);
  await chooser(page).setInputFiles(large.path);
  await expect(page.getByRole('alert')).toContainText('not enough browser storage');
  expect(await privateFiles(page)).toEqual([]);
});

test('cleans up when storage runs out in the middle of copying', async ({ page, context }) => {
  await openStorage(page);
  const session = await context.newCDPSession(page);
  await startLargeImport(page);
  await limitQuota(session, page, 20_000_000);
  await expect(page.getByRole('alert')).toContainText('not enough browser storage', { timeout: 30_000 });
  await expect(books(page)).toHaveCount(0);
  expect(await privateFiles(page)).toEqual([]);
});

for (const { scripts, works } of [
  { scripts: "'self' 'wasm-unsafe-eval'", works: true },
  { scripts: "'self'", works: false },
]) {
  test(`an import ${works ? 'works' : 'fails'} with script-src ${scripts}`, async ({ page }) => {
    const policy = [
      "default-src 'none'", `script-src ${scripts}`, "worker-src 'self'", "style-src 'self'",
      "img-src 'self' blob: data:", "font-src 'self' data:", "connect-src 'self'",
    ].join('; ');
    await page.route('**/*', async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, headers: { ...response.headers(), 'content-security-policy': policy } });
    });
    await openStorage(page);
    await chooser(page).setInputFiles(small);
    if (works) {
      await expect(announcement(page, 'Added single-column.pdf.')).toBeVisible();
      await showBook(page);
      await expect(stage(page)).toContainText(smallText);
    } else {
      await expect(page.getByRole('alert')).toBeVisible();
      await expect(books(page)).toHaveCount(0);
    }
  });
}

test('fits a 360 px screen with a long file name', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  await openStorage(page);
  await chooser(page).setInputFiles({
    name: `${'averylongfilename'.repeat(8)}.pdf`, mimeType: 'application/pdf', buffer: await readFile(small),
  });
  const fits = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(360);
  await showBook(page);
  await fits();
  await page.getByRole('button', { name: 'Original' }).click();
  await expect(drawnPage(page, 1)).toBeVisible();
  await fits();
  await closeBook(page);
  await expect(books(page)).toContainText('2 pages');
  await fits();
  await page.getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await fits();
});
