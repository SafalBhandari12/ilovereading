import { readFile } from 'node:fs/promises';
import { expect } from '@playwright/test';
import type { Locator as Place, Page } from '@playwright/test';
import { readEntry, readZip } from '../apps/web/src/storage/backup-zip-read';
import { zipWriter } from '../apps/web/src/storage/backup-zip-write';
import type { ZipWriter } from '../apps/web/src/storage/backup-zip-write';
import { fixture } from './reader-page';

type Bytes = Uint8Array<ArrayBuffer>;
type Record_ = Record<string, unknown>;

export const part = (page: Page, name: 'Save a backup' | 'Restore a backup' | 'Backup') => (
  name === 'Backup' ? page.getByRole('region', { name, exact: true }) : page.getByRole('group', { name })
);
export const button = (scope: Page | Place, name: string) => scope.getByRole('button', { name, exact: true });

export async function openDemo(page: Page, url: string) {
  await page.goto(url);
  await page.waitForFunction(() => 'backupDemo' in window);
}

/** Adds a fixture through the app's own import. Returns the id of the book. */
export async function addBook(page: Page, name: string, isPrepared = true): Promise<string> {
  const bytes = (await readFile(fixture(name))).toString('base64');
  return page.evaluate(async ({ bytes, name, isPrepared }) => {
    const blob = await (await fetch(`data:application/pdf;base64,${bytes}`)).blob();
    return window.backupDemo.add(new File([blob], name, { type: 'application/pdf' }), isPrepared);
  }, { bytes, name, isPrepared });
}

/** Writes records without any app code. `file` becomes a Blob, as older versions of the app stored it. */
export function putRecords(page: Page, records: Record<string, Record_[]>) {
  return page.evaluate(async (records) => {
    const open = indexedDB.open('reader-library');
    await new Promise((resolve) => { open.onsuccess = resolve; });
    const transaction = open.result.transaction(Object.keys(records), 'readwrite');
    for (const [store, list] of Object.entries(records)) {
      for (const { file, ...record } of list) {
        const [type = '', content = ''] = typeof file === 'string' ? file.split(',') : [];
        const bytes = Uint8Array.from(atob(content), (letter) => letter.charCodeAt(0));
        transaction.objectStore(store).put(file ? { ...record, blob: new Blob([bytes], { type }) } : record);
      }
    }
    await new Promise((resolve, reject) => { transaction.oncomplete = resolve; transaction.onabort = () => reject(transaction.error); });
    open.result.close();
  }, records);
}

export type Dump = Record<string, Record_[]>;

/** Every record of the library and the fingerprint of every file, read without any app code. */
export function dump(page: Page): Promise<Dump> {
  return page.evaluate(async () => {
    const hash = async (blob: Blob) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer())), (byte) => byte.toString(16).padStart(2, '0')).join('');
    const open = indexedDB.open('reader-library');
    await new Promise((resolve) => { open.onsuccess = resolve; });
    const result: Record<string, Record<string, unknown>[]> = {};
    for (const store of open.result.objectStoreNames) {
      const request = open.result.transaction(store).objectStore(store).getAll();
      await new Promise((resolve) => { request.onsuccess = resolve; });
      result[store] = await Promise.all((request.result as Record<string, unknown>[]).map(async ({ blob, bytes, ...record }) => {
        // Older records hold a file as a Blob, newer ones as bytes and a type.
        if (blob instanceof Blob) return { ...record, type: blob.type, sha256: await hash(blob) };
        return bytes instanceof ArrayBuffer ? { ...record, sha256: await hash(new Blob([bytes])) } : record;
      }));
    }
    open.result.close();
    // Playwright's WebKit has no private files on Windows. The PDFs are in the database below then.
    const folder = await navigator.storage.getDirectory().then((root) => root.getDirectoryHandle('reader-files', { create: true }), () => null);
    result.files = [];
    for await (const handle of (folder as unknown as { values(): AsyncIterable<FileSystemFileHandle> } | null)?.values() ?? []) {
      // The app may take a half copied file away in this moment.
      const file = await handle.getFile().catch((error: DOMException) => { if (error.name === 'NotFoundError') return null; throw error; });
      if (file) result.files.push({ name: handle.name, sha256: await hash(file) });
    }
    // Where a browser cannot write private files, the app keeps PDFs in pieces in a database.
    if ((await indexedDB.databases()).some(({ name }) => name === 'reader-file-chunks')) {
      const chunked = indexedDB.open('reader-file-chunks');
      await new Promise((resolve) => { chunked.onsuccess = resolve; });
      const all = async (store: string, method: 'getAll' | 'getAllKeys') => {
        const request = chunked.result.transaction(store).objectStore(store)[method]() as IDBRequest<unknown[]>;
        await new Promise((resolve) => { request.onsuccess = resolve; });
        return request.result;
      };
      const [files, keys, chunks] = [await all('files', 'getAll') as { id: string }[], await all('chunks', 'getAllKeys') as [string, number][], await all('chunks', 'getAll') as ArrayBuffer[]];
      for (const { id } of files) result.files.push({ name: id, sha256: await hash(new Blob(chunks.filter((_, index) => keys[index]?.[0] === id))) });
      chunked.result.close();
    }
    return result;
  });
}

/** What has to be equal on two devices: everything, except for how a device names its copy of a file. */
export function canonical({ books = [], files = [], details = [], preferences = [], ...rest }: Dump, without: string[] = []) {
  const fileOf = new Map(books.map(({ id, fileId }) => [id, fileId]));
  const all: Dump = {
    ...rest,
    books: books.map(({ fileId, store, ...book }) => ({ ...book, storedIn: store, fileSha256: files.find(({ name }) => name === fileId)?.sha256 ?? 'missing' })),
    details: details.map(({ foundIn, ...record }) => ({ ...record, ...(foundIn !== undefined && { foundIn: foundIn === fileOf.get(record.bookId) ? 'this file' : 'another file' }) })),
    preferences,
    files: files.map(({ sha256 }) => ({ sha256 })),
  };
  for (const name of ['backups', 'drafts', 'imports', 'search', ...without]) delete all[name];
  const text = (value: unknown): string => JSON.stringify(value, (_, part: unknown) => (
    typeof part === 'object' && part !== null && !Array.isArray(part) ? Object.fromEntries(Object.entries(part).sort(([a], [b]) => (a < b ? -1 : 1))) : part
  ));
  return Object.fromEntries(Object.entries(all).sort(([a], [b]) => (a < b ? -1 : 1)).map(([name, list]) => [name, list.map(text).sort()]));
}

/** Lets the save dialog of the browser choose this file of the private file system. */
export function mockPicker(page: Page, name = 'chosen.zip') {
  return page.addInitScript((name) => {
    Object.assign(window, { showSaveFilePicker: async () => (await navigator.storage.getDirectory()).getFileHandle(name, { create: true }) });
  }, name);
}
/** Like Firefox and Safari. */
export const withoutPicker = (page: Page) => page.addInitScript(() => { Object.assign(window, { showSaveFilePicker: undefined }); });

export async function chosenFile(page: Page, name = 'chosen.zip'): Promise<Bytes | null> {
  const text = await page.evaluate(async (name) => {
    const handle = await (await navigator.storage.getDirectory()).getFileHandle(name).catch(() => null);
    if (!handle) return null;
    const reader = new FileReader();
    reader.readAsDataURL(await handle.getFile());
    await new Promise((resolve) => { reader.onload = resolve; });
    return String(reader.result);
  }, name);
  return text === null ? null : new Uint8Array(Buffer.from(text.split(',')[1] ?? '', 'base64'));
}

export const choose = (page: Page, bytes: Uint8Array, name = 'library-backup.zip') => (
  page.getByLabel('Choose a backup file', { exact: true }).and(page.locator('input')).setInputFiles({ name, mimeType: 'application/zip', buffer: Buffer.from(bytes) })
);

export async function saveBackup(page: Page): Promise<Bytes> {
  await button(part(page, 'Save a backup'), 'Save a backup').click();
  await expect(part(page, 'Save a backup').getByRole('status')).toContainText('Backup saved with', { timeout: 40_000 });
  const bytes = await chosenFile(page);
  if (!bytes) throw new Error('No file was written.');
  return bytes;
}

const live = new AbortController().signal;
const limits = { entries: 1e6, directoryBytes: 1e9 };
const join = async (chunks: AsyncIterable<Bytes>) => {
  const parts: Bytes[] = [];
  for await (const chunk of chunks) parts.push(chunk.slice());
  return new Uint8Array(await new Blob(parts).arrayBuffer());
};

export type Content = Map<string, Bytes>;

/** Unpacks a backup. */
export async function unpack(bytes: Bytes): Promise<Content> {
  const file = new Blob([bytes]);
  const content: Content = new Map();
  for (const [path, entry] of await readZip(file, limits, live)) content.set(path, await join(readEntry(file, entry, live)));
  return content;
}

export const textOf = (content: Content, path: string) => new TextDecoder().decode(content.get(path));
export const linesOf = <T = Record_>(content: Content, path: string) => textOf(content, path).split('\n').filter((line) => line.trim()).map((line) => JSON.parse(line) as T);
export const bytesOf = (text: string) => new TextEncoder().encode(text) as Bytes;
export const toLines = (records: unknown[]) => bytesOf(records.map((record) => `${JSON.stringify(record)}\n`).join(''));

type Listed = Awaited<ReturnType<ZipWriter['add']>>;
type Forgery = {
  /** Changes the content before the manifest is made. */
  change?: (content: Content) => void;
  /** Changes the manifest after it was made right. */
  manifest?: (manifest: Record_ & { entries: { path: string; size: number; sha256: string }[]; counts: Record<string, number> }) => void;
  /** Changes what the archive says about an entry. */
  list?: (entry: Listed) => Listed[];
};

/** Packs a backup again. The manifest fits the content, so that only the intended fault is in it. */
export async function repack(original: Content, { change, manifest: changeManifest, list = (entry) => [entry] }: Forgery): Promise<Bytes> {
  const content = new Map(original);
  change?.(content);
  const parts: Bytes[] = [];
  const zip = zipWriter({ write: async (bytes) => { parts.push(bytes.slice()); } }, new Date());
  async function* once(bytes: Bytes) { yield bytes; }
  const entries: Listed[] = [];
  for (const [path, bytes] of content) {
    if (path === 'manifest.json') continue;
    const entry = await zip.add(path, once(bytes), { size: bytes.length, compress: path.endsWith('.jsonl') });
    entries.push(entry);
    for (const listed of list(entry)) zip.list(listed);
  }
  if (content.has('manifest.json')) {
    const manifest = JSON.parse(textOf(content, 'manifest.json')) as Parameters<NonNullable<typeof changeManifest>>[0];
    manifest.entries = entries.map(({ path, size, sha256 }) => ({ path, size, sha256 }));
    for (const kind of Object.keys(manifest.counts)) manifest.counts[kind] = linesOf(content, `records/${kind}.jsonl`).length;
    changeManifest?.(manifest);
    zip.list(await zip.add('manifest.json', once(bytesOf(JSON.stringify(manifest))), { compress: true }));
  }
  await zip.finish();
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}

/** Changes the directory of an archive, where the attributes and sizes are. */
export function patchDirectory(bytes: Bytes, path: string, change: (view: DataView, at: number) => void): Bytes {
  const copy = bytes.slice();
  const view = new DataView(copy.buffer);
  for (let at = 0; at + 46 < copy.length; at += 1) {
    if (view.getUint32(at, true) !== 0x02014b50) continue;
    const name = new TextDecoder().decode(copy.subarray(at + 46, at + 46 + view.getUint16(at + 28, true)));
    if (name === path) change(view, at);
  }
  return copy;
}
