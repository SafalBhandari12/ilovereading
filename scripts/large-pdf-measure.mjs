// Measures how the reader stores, shows and prepares the files from large-pdf.mjs in a real browser.
// Usage: node scripts/large-pdf-measure.mjs <app origin> [chromium|firefox|webkit] [preset ...]
// Chromium also reports process memory (Windows and Linux). Numbers are for this machine only.
import { spawn } from 'node:child_process';
import console from 'node:console';
import { once } from 'node:events';
import { existsSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { cpus, platform, release, tmpdir, totalmem } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import process from 'node:process';
import { createInterface } from 'node:readline';
import * as playwright from '@playwright/test';
import { generate, largePdfDirectory, presets } from './large-pdf.mjs';

const [origin, browserName = 'chromium', ...requested] = process.argv.slice(2);
if (!origin || !['chromium', 'firefox', 'webkit'].includes(browserName)) {
  throw new Error('Usage: node scripts/large-pdf-measure.mjs <app origin> [chromium|firefox|webkit] [preset ...]');
}
const names = requested.length > 0 ? requested : Object.keys(presets);
const patience = { timeout: 1_800_000 };
const mebibytes = (bytes) => Math.round(bytes / 1024 / 1024);
const rounded = (ms) => Math.round(ms);
const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

/** Samples one process about five times a second and keeps the peak since the last reset. */
async function watchProcess(pid) {
  const windows = platform() === 'win32';
  const child = windows
    ? spawn('powershell', ['-NoProfile', '-Command',
      `while ($p = Get-Process -Id ${pid} -ErrorAction SilentlyContinue) { "$($p.WorkingSet64) $($p.PrivateMemorySize64)"; Start-Sleep -Milliseconds 150 }`])
    : spawn('sh', ['-c', `while ps -o rss= -p ${pid}; do sleep 0.15; done`]);
  let last = { residentMiB: 0, privateMiB: 0 };
  let peak = last;
  const lines = createInterface({ input: child.stdout });
  lines.on('line', (line) => {
    const [resident = 0, committed = 0] = line.trim().split(/\s+/).map(Number);
    last = { residentMiB: mebibytes(windows ? resident : resident * 1024), privateMiB: mebibytes(committed) };
    peak = {
      residentMiB: Math.max(peak.residentMiB, last.residentMiB),
      privateMiB: Math.max(peak.privateMiB, last.privateMiB),
    };
  });
  await once(lines, 'line');
  return {
    reset() { peak = last; },
    read: () => ({ now: last, peak }),
    stop: () => child.kill(),
  };
}

async function rendererPid(browser) {
  const session = await browser.newBrowserCDPSession();
  const { processInfo } = await session.send('SystemInfo.getProcessInfo');
  await session.detach();
  // The page under test is the only one that has done any work.
  return processInfo.filter(({ type }) => type === 'renderer').sort((a, b) => b.cpuTime - a.cpuTime)[0].id;
}

async function measure(name) {
  const path = join(largePdfDirectory, `${name}.pdf`);
  if (!existsSync(path)) await generate(name);
  const { pageCount } = presets[name];
  const profile = await mkdtemp(join(tmpdir(), 'rm-'));
  const context = await playwright[browserName].launchPersistentContext(profile, { baseURL: origin });
  const page = context.pages()[0] ?? await context.newPage();
  let memory;
  try {
    await page.goto('/app#library');
    const input = page.getByLabel('Add PDFs');
    await page.getByRole('heading', { name: 'Storage on this device' }).waitFor();
    const session = browserName === 'chromium' ? await context.newCDPSession(page) : undefined;
    if (session) memory = await watchProcess(await rendererPid(context.browser()));
    const result = { file: name, browser: `${browserName} ${context.browser()?.version() ?? ''}` };

    const pageHeap = async () => {
      if (!session) return undefined;
      const { usedSize } = await session.send('Runtime.getHeapUsage');
      return mebibytes(usedSize);
    };
    const stage = async (label, run) => {
      await page.waitForTimeout(1000);
      memory?.reset();
      const started = performance.now();
      const details = await run();
      const ms = rounded(performance.now() - started);
      const pageHeapMiB = await pageHeap();
      await page.waitForTimeout(500);
      result[label] = { ms, ...details, ...(memory && { pageHeapMiB, ...memory.read() }) };
    };

    await stage('idle', async () => ({}));
    await stage('import', async () => {
      await input.setInputFiles(path);
      await page.getByRole('status').filter({ hasText: `Added ${name}.pdf.` }).waitFor({ ...patience, state: 'attached' });
      const timings = await page.evaluate(() => Object.fromEntries(
        globalThis.performance.getEntriesByType('measure').map((entry) => [entry.name, Math.round(entry.duration)]),
      ));
      return timings;
    });

    const drawn = (number) => page.locator(`canvas[data-drawn][aria-label="Original page ${number}"]`);
    const prepared = performance.now();
    await stage('firstPage', async () => {
      await page.getByRole('link', { name: `Open ${name}.pdf` }).click();
      await drawn(1).waitFor(patience);
      return {};
    });
    // The text is prepared in the background meanwhile, as it is for a reader.
    await stage('jumpsWhilePreparing', async () => {
      const times = [];
      for (let jump = 1; jump <= 20; jump += 1) {
        const number = 1 + ((jump * 617) % pageCount);
        await page.getByRole('spinbutton', { name: 'Page' }).fill(String(number));
        const started = performance.now();
        await page.getByRole('button', { name: 'Go', exact: true }).click();
        await drawn(number).waitFor(patience);
        times.push(performance.now() - started);
      }
      return { medianMs: rounded(median(times)), slowestMs: rounded(Math.max(...times)) };
    });
    await stage('restOfText', async () => {
      await page.getByRole('button', { name: 'Read as a book' }).waitFor(patience);
      return { sinceImportMs: rounded(performance.now() - prepared) };
    });
    await stage('reopen', async () => {
      await page.getByRole('button', { name: 'Read as a book' }).click();
      await page.locator('.reflow-progress [role=status]').filter({ hasText: 'PDF page' }).waitFor(patience);
      await page.addInitScript(() => {
        const tasks = [];
        globalThis.longTasks = tasks;
        try {
          new globalThis.PerformanceObserver((list) => tasks.push(...list.getEntries().map(({ duration }) => Math.round(duration)))).observe({ type: 'longtask' });
        } catch {
          // Only Chromium reports long tasks.
        }
      });
      const started = performance.now();
      await page.reload();
      await page.getByRole('group', { name: 'Book text' }).waitFor(patience);
      const shownMs = rounded(performance.now() - started);
      await page.locator('.reflow-progress [role=status]').filter({ hasText: 'PDF page' }).waitFor(patience);
      return { shownMs, longTasksMs: await page.evaluate(() => globalThis.longTasks.sort((a, b) => b - a).slice(0, 5)) };
    });
    return result;
  } finally {
    memory?.stop();
    await context.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 5 });
  }
}

console.log(`${new Date().toISOString().slice(0, 10)}, ${platform()} ${release()}, ${cpus()[0]?.model.trim()}, ${mebibytes(totalmem())} MiB RAM`);
for (const name of names) console.log(JSON.stringify(await measure(name)));
