import { createSHA256 } from 'hash-wasm';
import { FileProblem, readPictureHeader, readSoundType } from '../scenes/file-kinds';
import { assetPath, kindOfPath, limits, manifestPath, originalPath, pagesPath, readManifest, recordKinds, recordsPath, sizeLimit } from './backup-format';
import type { EntryKind, Manifest } from './backup-format';
import { BackupError } from './backup-error';
import { isOfDevice } from './backup-library';
import { readPage, readRecord } from './backup-records';
import type { BackupAsset, BackupPage, BackupRecords, Read } from './backup-records';
import { readEntry, readZip } from './backup-zip-read';
import type { ZipEntry } from './backup-zip-read';
import type { Bytes } from './backup-zip-write';

export type CheckProgress = { bytes: number; total: number };
type Options = { signal: AbortSignal; onProgress: (progress: CheckProgress) => void };

/** A backup whose every byte was read and found to be what the manifest says. */
export type CheckedBackup = {
  file: File;
  manifest: Manifest;
  records: BackupRecords;
  entries: Map<string, ZipEntry>;
  hashes: Map<string, string>;
  /** Usable prepared pages of each book, always the first ones. */
  pages: Map<string, number>;
  /** Records that no version of this app could have written. They are left out. */
  unreadable: number;
};

const damaged = () => new BackupError('damaged');

async function readText(file: Blob, entry: ZipEntry, signal: AbortSignal) {
  const parts: Bytes[] = [];
  for await (const part of readEntry(file, entry, signal)) parts.push(part.slice());
  return new Blob(parts).text();
}

/** Splits text into lines without ever holding more than one long line. */
export async function* readLines(chunks: AsyncIterable<Bytes>, maxBytes: number): AsyncGenerator<string> {
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
  let rest = '';
  const decode = (chunk?: Bytes) => {
    try {
      return chunk ? decoder.decode(chunk, { stream: true }) : decoder.decode();
    } catch (cause) {
      throw new BackupError('damaged', { cause });
    }
  };
  for await (const chunk of chunks) {
    const lines = (rest + decode(chunk)).split('\n');
    rest = lines.pop() ?? '';
    if (rest.length > maxBytes) throw new BackupError('too-large');
    for (const line of lines) if (line) yield line;
  }
  rest += decode();
  if (rest) yield rest;
}

/** Undefined for a line that is not a valid record. */
export function parseLine<T>(line: string, read: Read<T>): T | undefined {
  try {
    return read(JSON.parse(line));
  } catch {
    return undefined;
  }
}

/** The type that a browser would really see in these bytes. Undefined for anything that is not a picture or a sound. */
function mediaType(kind: BackupAsset['kind'], start: Uint8Array) {
  try {
    return readPictureHeader(start).type;
  } catch (error) {
    if (!(error instanceof FileProblem)) return undefined;
  }
  try {
    return kind === 'scene' ? readSoundType(start) : undefined;
  } catch {
    return undefined;
  }
}

const hasPdfHeader = (start: Uint8Array) => new TextDecoder('latin1').decode(start.subarray(0, 1024)).includes('%PDF-');

/** Every file in the archive has a known name and is listed in the manifest, and the other way round. */
function checkContents(entries: ReadonlyMap<string, ZipEntry>, manifest: Manifest) {
  const listed = new Map(manifest.entries.map((entry) => [entry.path, entry]));
  if (listed.size !== manifest.entries.length || listed.size !== entries.size - 1) throw damaged();
  for (const [path, entry] of entries) {
    const kind = kindOfPath(path);
    if (!kind) throw new BackupError('unsafe');
    if (kind.kind !== 'manifest' && listed.get(path)?.size !== entry.size) throw damaged();
    if (entry.size > sizeLimit(kind, entry.method)) throw new BackupError('too-large');
  }
  const recordBytes = recordKinds.map((kind) => entries.get(recordsPath(kind))?.size);
  if (recordBytes.includes(undefined)) throw damaged();
  if (recordBytes.reduce<number>((sum, size) => sum + (size ?? 0), 0) > limits.recordBytes) throw new BackupError('too-large');
}

/**
 * Reads the whole backup and checks it before anything is written: structure, names, limits, checksums,
 * and every single record. Throws at the first sign that the file is damaged or was not made by this app.
 */
export async function checkBackup(file: File, { signal, onProgress }: Options): Promise<CheckedBackup> {
  const entries = await readZip(file, limits.zip, signal);
  const manifestEntry = entries.get(manifestPath);
  if (!manifestEntry) throw new BackupError('not-a-backup');
  if (manifestEntry.size > limits.manifestBytes) throw new BackupError('too-large');
  const manifest = readManifest(await readText(file, manifestEntry, signal));
  checkContents(entries, manifest);
  const hashes = new Map(manifest.entries.map(({ path, sha256 }) => [path, sha256]));

  const progress = { bytes: 0, total: manifest.entries.reduce((sum, { size }) => sum + size, 0) };
  /** Reads an entry to its end and compares its fingerprint. `use` sees the content before that. */
  async function readChecked(path: string, use?: (content: AsyncGenerator<Bytes>) => Promise<void>) {
    const entry = entries.get(path);
    if (!entry) throw damaged();
    const hash = await createSHA256();
    hash.init();
    const content = async function* () {
      for await (const chunk of readEntry(file, entry, signal)) {
        hash.update(chunk);
        progress.bytes += chunk.byteLength;
        onProgress({ ...progress });
        yield chunk;
      }
    }();
    await use?.(content);
    for await (const chunk of content) void chunk;
    if (hash.digest('hex') !== hashes.get(path)) throw damaged();
  }

  let unreadable = 0;
  const records = Object.fromEntries(recordKinds.map((kind) => [kind, []])) as unknown as BackupRecords;
  for (const kind of recordKinds) {
    const seen = new Set<string>();
    let count = 0;
    await readChecked(recordsPath(kind), async (content) => {
      for await (const line of readLines(content, limits.recordLineBytes)) {
        count += 1;
        const record = parseLine<BackupRecords[typeof kind][number]>(line, readRecord[kind]);
        const key = record && ('id' in record ? record.id : record.bookId);
        if (!record || !key || seen.has(key)) unreadable += 1;
        else {
          seen.add(key);
          (records[kind] as unknown[]).push(record);
        }
      }
    });
    if (count !== manifest.counts[kind]) throw damaged();
  }
  unreadable += dropDoubles(records);
  records.preferences = records.preferences.filter((preference) => !isOfDevice(preference));

  const pages = new Map<string, number>();
  const media = new Map<string, string | undefined>();
  const assets = new Map(records.assets.map((asset) => [asset.id, asset]));
  for (const { path } of manifest.entries) {
    const kind = kindOfPath(path) as EntryKind;
    if (kind.kind === 'readme') await readChecked(path);
    if (kind.kind === 'original') {
      if (hashes.get(path) !== kind.id) throw damaged();
      await readChecked(path, async (content) => {
        const { value } = await content.next();
        if (!value || !hasPdfHeader(value)) throw new BackupError('unsafe');
      });
    }
    if (kind.kind === 'asset') {
      await readChecked(path, async (content) => {
        const { value } = await content.next();
        const asset = assets.get(kind.id);
        if (asset && value && asset.size === entries.get(path)?.size) media.set(kind.id, mediaType(asset.kind, value));
      });
    }
    if (kind.kind === 'pages') await readChecked(path, async (content) => { pages.set(kind.id, await countPages(content)); });
  }

  // The type comes from the content. What the record says about it is never used.
  const usable = records.assets.flatMap((asset) => {
    const type = entries.has(assetPath(asset.id)) ? media.get(asset.id) : undefined;
    return type ? [{ ...asset, type }] : [];
  });
  unreadable += records.assets.length - usable.length;
  return { file, manifest, records: { ...records, assets: usable }, entries, hashes, pages, unreadable };
}

/** The library allows one book for each file. Returns how many were left out. */
function dropDoubles(records: BackupRecords) {
  const seen = new Set<string>();
  const books = records.books.filter(({ sha256 }) => !seen.has(sha256) && Boolean(seen.add(sha256)));
  const dropped = records.books.length - books.length;
  records.books = books;
  return dropped;
}

/** How many pages can be used, counted from the first. One that is not valid ends the useful part. */
async function countPages(content: AsyncIterable<Bytes>) {
  let count = 0;
  let isWhole = true;
  for await (const line of readLines(content, limits.pageLineBytes)) {
    const page: BackupPage | undefined = isWhole ? parseLine(line, readPage) : undefined;
    isWhole = page?.pageIndex === count && page.page.pageIndex === count && count < limits.pagesPerBook;
    if (isWhole) count += 1;
  }
  return count;
}

export const hasOriginal = ({ entries }: CheckedBackup, sha256: string) => entries.has(originalPath(sha256));

/** The usable prepared pages of a book of the backup, read again from the file. */
export async function* pagesOfBackup({ file, entries, pages }: CheckedBackup, bookId: string, signal: AbortSignal): AsyncGenerator<BackupPage> {
  const entry = entries.get(pagesPath(bookId));
  let left = pages.get(bookId) ?? 0;
  if (!entry || left === 0) return;
  for await (const line of readLines(readEntry(file, entry, signal), limits.pageLineBytes)) {
    const page = parseLine(line, readPage);
    if (!page) throw damaged();
    yield page;
    left -= 1;
    if (left === 0) return;
  }
}
