/* global document, process, setTimeout, URL */
// Takes the pictures of the landing page from the running app, so they always show what the app looks like.
// Usage: pnpm build, then node scripts/landing-pictures.mjs [draft folder]. Build again afterwards.
// READER_OUT_DIR chooses the build, as for scripts/serve.mjs.
import { spawn } from 'node:child_process';
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { books, pageOf } from './pictures/books.mjs';

const web = fileURLToPath(new URL('../apps/web/', import.meta.url));
const output = process.argv[2] ?? join(web, 'landing/pictures');
const port = 4336;
const site = `http://127.0.0.1:${port}`;
const work = join(tmpdir(), `reader-pictures-${process.pid}`);
await mkdir(output, { recursive: true });
await mkdir(work, { recursive: true });

const server = spawn(process.execPath, [fileURLToPath(new URL('./serve.mjs', import.meta.url)), String(port)], { stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise((resolve, reject) => {
  server.stdout.once('data', resolve);
  server.once('exit', () => reject(new Error('The build could not be served. Run pnpm build first.')));
});
const browser = await chromium.launch();

async function makeBooks() {
  const page = await browser.newPage();
  const files = [];
  for (const book of books) {
    await page.setContent(pageOf(book));
    const path = join(work, `${book.title}.pdf`);
    await page.pdf({ path, preferCSSPageSize: true, printBackground: true, tagged: true });
    files.push(path);
  }
  await page.close();
  return files;
}

/** WebP is about a third of a PNG here. The browser is the only encoder at hand. */
async function save(page, name, { width, height, quality = 0.74 }) {
  const png = await page.screenshot({ animations: 'disabled' });
  const encoder = await browser.newPage();
  const data = await encoder.evaluate(async ({ png, width, height, quality }) => {
    const image = document.createElement('img');
    image.src = `data:image/png;base64,${png}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, width, height);
    return canvas.toDataURL('image/webp', quality).split(',')[1];
  }, { png: png.toString('base64'), width, height, quality });
  await encoder.close();
  await writeFile(join(output, `${name}.webp`), data, 'base64');
}

async function openApp({ width, height, scheme, files }) {
  const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, colorScheme: scheme, serviceWorkers: 'block' });
  const page = await context.newPage();
  await page.goto(`${site}/app#library`);
  await page.getByLabel('Add PDFs').first().setInputFiles(files);
  const shelf = page.getByRole('list', { name: 'All books' });
  for (const { title } of books.slice(0, files.length)) await shelf.getByRole('heading', { name: title }).waitFor({ timeout: 60_000 });
  // The shelf is what the picture is about, not the report of what was added.
  if (files.length > 0) await page.getByRole('region', { name: 'Added books' }).getByRole('button', { name: 'Clear' }).click();
  // Books that wait for their cover or text say so.
  await page.locator('.library-books').getByText('Text is prepared soon').or(page.locator('.library-books').getByText(/%/)).first().waitFor({ state: 'hidden', timeout: 60_000 });
  await pause(1500);
  return page;
}

const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

async function openBook(page, title) {
  await page.getByRole('list', { name: 'All books' }).getByRole('heading', { name: title }).getByRole('link').click();
  const read = page.getByRole('button', { name: 'Read as a book' });
  const status = page.locator('.reflow-progress').getByRole('status');
  await status.or(read).filter({ visible: true }).first().waitFor({ timeout: 60_000 });
  if (await read.isVisible()) await read.click();
  await status.waitFor();
}

/** From the cover to the first page of the chapter. */
async function goToText(page) {
  // With the mouse, because the keyboard would put a focus ring around the page.
  await page.getByRole('button', { name: /^Next/ }).click();
  await page.mouse.move(0, 0);
  await pause(1500);
}

async function setScene(page, name) {
  await page.getByRole('button', { name: /scene/i }).first().click();
  await page.getByText(name, { exact: true }).first().click();
  await pause(1500);
  await page.keyboard.press('Escape');
  await page.evaluate(() => document.activeElement?.blur());
}

async function socialCard() {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
  const icon = await readFile(join(web, 'public/icons/icon.svg'), 'utf8');
  const picture = (await readFile(join(output, 'reader-light.webp'))).toString('base64');
  await page.setContent(`<style>
    body { display: grid; grid-template-columns: 470px 1fr; align-items: center; gap: 40px; margin: 0; height: 630px; overflow: hidden; background: #f6f7f6; color: #1b1f21; font-family: 'Palatino Linotype', Palatino, Georgia, serif }
    div { padding-left: 70px } svg { width: 72px } h1 { margin: 28px 0 14px; font-size: 58px; line-height: 1.08 } p { margin: 0; color: #596064; font: 25px/1.4 system-ui }
    img { height: 500px; border: 1px solid #dde1df; border-radius: 14px; box-shadow: 0 20px 60px rgb(20 30 28 / .18) }
  </style><div>${icon}<h1>Read your PDFs like books</h1><p>Offline Reader. Everything stays on your device.</p></div><img src="data:image/webp;base64,${picture}">`);
  await page.waitForFunction(() => document.querySelector('img').complete);
  await page.screenshot({ path: process.argv[2] ? join(output, 'social-card.png') : join(web, 'public/social-card.png') });
  await page.close();
}

try {
  const files = await makeBooks();
  for (const scheme of ['light', 'dark']) {
    const desk = await openApp({ width: 1280, height: 640, scheme, files });
    await save(desk, `library-${scheme}`, { width: 1200, height: 600 });
    await desk.setViewportSize({ width: 1280, height: 800 });
    await openBook(desk, 'Pride and Prejudice');
    await goToText(desk);
    await save(desk, `reader-${scheme}`, { width: 1600, height: 1000 });
    await desk.context().close();

    const paper = await openApp({ width: 1120, height: 784, scheme, files: [] });
    await paper.getByRole('button', { name: 'A paper with two columns' }).click();
    await paper.getByRole('list', { name: 'All books' }).getByRole('heading').first().waitFor({ timeout: 60_000 });
    await openBook(paper, /./);
    await paper.getByRole('button', { name: /original/i }).first().click();
    await pause(2000);
    await save(paper, `original-${scheme}`, { width: 1200, height: 840 });
    await paper.context().close();

    const phone = await openApp({ width: 390, height: 550, scheme, files: files.slice(0, 1) });
    await openBook(phone, 'Pride and Prejudice');
    await goToText(phone);
    await save(phone, `reader-phone-${scheme}`, { width: 780, height: 1100 });
    await phone.context().close();
  }
  const scene = await openApp({ width: 390, height: 700, scheme: 'light', files: files.slice(0, 1) });
  await openBook(scene, 'Pride and Prejudice');
  await goToText(scene);
  await setScene(scene, 'Rainy evening');
  await save(scene, 'scene-phone', { width: 780, height: 1400 });
  await socialCard();
} finally {
  await browser.close();
  server.kill();
  await rm(work, { recursive: true, force: true });
}
