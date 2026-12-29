import { createCRC32 } from 'hash-wasm';
import { BackupError, toBackupError } from './backup-error';
import { deflated, describedAfter, max16, max32, signature, stored, utf8Names, zip64Extra } from './backup-zip-format';
import type { Method } from './backup-zip-format';
import type { Bytes } from './backup-zip-write';

/** One file of the archive. `begin` is where its content starts. */
export type ZipEntry = { path: string; method: Method; crc: number; packed: number; size: number; begin: number };

/** Larger archives are refused before anything of them is read. */
export type ZipLimits = { entries: number; directoryBytes: number };

const damaged = () => new BackupError('damaged');
const unsafe = () => new BackupError('unsafe');

/** Compression hints. Everything else, such as encryption, is no part of a backup. */
const harmlessFlags = 0b110 | describedAfter | utf8Names;
const maxNameLength = 200;
const fileKind = 0xf000;
const plainKind = 0x8000;
const storedPieceBytes = 4 * 1024 * 1024;
/** One packed byte can become 1,032 bytes, and the browser hands over all of a piece at once. */
const packedPieceBytes = 16 * 1024;

async function readBytes(file: Blob, begin: number, end: number): Promise<Bytes> {
  if (begin < 0 || end > file.size || begin > end) throw damaged();
  let bytes: Bytes;
  try {
    bytes = new Uint8Array(await file.slice(begin, end).arrayBuffer());
  } catch (cause) {
    throw toBackupError(cause, 'file');
  }
  if (bytes.byteLength !== end - begin) throw new BackupError('file');
  return bytes;
}

const viewOf = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

function big(view: DataView, at: number) {
  const value = view.getBigUint64(at, true);
  if (value > BigInt(Number.MAX_SAFE_INTEGER)) throw damaged();
  return Number(value);
}

/** The path has to be plain and stay inside. What the app then accepts is a short list of its own names. */
function safePath(bytes: Uint8Array) {
  const path = String.fromCharCode(...bytes);
  const isPlain = /^[A-Za-z0-9._-]+(\/[A-Za-z0-9._-]+)*$/.test(path);
  if (!isPlain || path.split('/').some((part) => /^\.+$/.test(part))) throw unsafe();
  return path;
}

type Directory = { start: number; size: number; count: number };

async function findDirectory(file: Blob): Promise<Directory> {
  // The end record is the last thing in the file, unless a comment follows it.
  const tail = await readBytes(file, Math.max(0, file.size - 22 - max16), file.size);
  const view = viewOf(tail);
  let at = tail.length - 22;
  while (at >= 0 && !(view.getUint32(at, true) === signature.end && at + 22 + view.getUint16(at + 20, true) === tail.length)) at -= 1;
  if (at < 0) throw new BackupError(await startsLikeZip(file) ? 'damaged' : 'not-a-backup');
  const end = file.size - tail.length + at;
  if (view.getUint16(at + 4, true) !== 0 || view.getUint16(at + 6, true) !== 0) throw damaged();
  const small = { count: view.getUint16(at + 10, true), size: view.getUint32(at + 12, true), start: view.getUint32(at + 16, true) };
  const isLarge = at >= 20 && view.getUint32(at - 20, true) === signature.locator64;
  if (!isLarge) {
    if (view.getUint16(at + 8, true) !== small.count || small.start + small.size !== end) throw damaged();
    return small;
  }
  const end64 = big(view, at - 20 + 8);
  const record = viewOf(await readBytes(file, end64, end64 + 56));
  if (record.getUint32(0, true) !== signature.end64 || end64 + 12 + big(record, 4) !== end - 20) throw damaged();
  const large = { count: big(record, 32), size: big(record, 40), start: big(record, 48) };
  const agrees = (value: number, limit: number, whole: number) => value === limit || value === whole;
  if (large.start + large.size !== end64 || big(record, 24) !== large.count
    || !agrees(small.count, max16, large.count) || !agrees(small.size, max32, large.size) || !agrees(small.start, max32, large.start)) throw damaged();
  return large;
}

async function startsLikeZip(file: Blob) {
  return file.size >= 4 && viewOf(await readBytes(file, 0, 4)).getUint32(0, true) === signature.local;
}

type Listed = Omit<ZipEntry, 'begin'> & { offset: number };

/** Reads the values that did not fit into the short fields, in their fixed order. */
function largeValues(extra: Uint8Array, wanted: number) {
  const view = viewOf(extra);
  for (let at = 0; at + 4 <= extra.length;) {
    const length = view.getUint16(at + 2, true);
    if (at + 4 + length > extra.length) throw damaged();
    if (view.getUint16(at, true) === zip64Extra) {
      if (length < wanted * 8) throw damaged();
      return Array.from({ length: wanted }, (_, index) => big(view, at + 4 + index * 8));
    }
    at += 4 + length;
  }
  throw damaged();
}

function parseDirectory(bytes: Bytes, count: number): Listed[] {
  const view = viewOf(bytes);
  const paths = new Set<string>();
  const entries: Listed[] = [];
  let at = 0;
  while (entries.length < count) {
    if (at + 46 > bytes.length || view.getUint32(at, true) !== signature.central) throw damaged();
    const flags = view.getUint16(at + 8, true);
    const method = view.getUint16(at + 10, true);
    const nameLength = view.getUint16(at + 28, true);
    const extraLength = view.getUint16(at + 30, true);
    const next = at + 46 + nameLength + extraLength + view.getUint16(at + 32, true);
    if (next > bytes.length || view.getUint16(at + 34, true) !== 0) throw damaged();
    if (nameLength === 0 || nameLength > maxNameLength || (flags & ~harmlessFlags) !== 0) throw unsafe();
    if (method !== stored && method !== deflated) throw unsafe();
    // Unix keeps the kind of file here. A link could point anywhere on the device.
    const kind = (view.getUint32(at + 38, true) >>> 16) & fileKind;
    if (kind !== 0 && kind !== plainKind) throw unsafe();
    const path = safePath(bytes.subarray(at + 46, at + 46 + nameLength));
    // Some systems treat names as equal that differ only in capitals.
    if (paths.has(path.toLowerCase())) throw unsafe();
    paths.add(path.toLowerCase());

    let [size, packed, offset] = [view.getUint32(at + 24, true), view.getUint32(at + 20, true), view.getUint32(at + 42, true)];
    const isLarge = [size, packed, offset].map((value) => value === max32);
    if (isLarge.includes(true)) {
      const extra = bytes.subarray(at + 46 + nameLength, at + 46 + nameLength + extraLength);
      const values = largeValues(extra, isLarge.filter(Boolean).length);
      if (isLarge[0]) size = values.shift() ?? 0;
      if (isLarge[1]) packed = values.shift() ?? 0;
      if (isLarge[2]) offset = values.shift() ?? 0;
    }
    if (method === stored && size !== packed) throw damaged();
    entries.push({ path, method, crc: view.getUint32(at + 16, true), size, packed, offset });
    at = next;
  }
  if (at !== bytes.length) throw damaged();
  return entries;
}

/** The entry's own header has to say the same as the directory. Returns where the content starts. */
async function contentStart(file: Blob, { path, method, offset }: Listed) {
  const header = await readBytes(file, offset, offset + 30 + path.length);
  const view = viewOf(header);
  if (view.getUint32(0, true) !== signature.local) throw damaged();
  if (view.getUint16(8, true) !== method || view.getUint16(26, true) !== path.length
    || String.fromCharCode(...header.subarray(30)) !== path) throw unsafe();
  return offset + 30 + path.length + view.getUint16(28, true);
}

/** Lists the archive after checking its structure. Nothing is unpacked, and no content is trusted yet. */
export async function readZip(file: Blob, limits: ZipLimits, signal: AbortSignal): Promise<Map<string, ZipEntry>> {
  const directory = await findDirectory(file);
  // Each entry needs at least 46 bytes, so the count is bounded by the size as well.
  if (directory.count > limits.entries || directory.size > limits.directoryBytes) throw new BackupError('too-large');
  if (directory.count * 46 > directory.size) throw damaged();
  const listed = parseDirectory(await readBytes(file, directory.start, directory.start + directory.size), directory.count);
  const entries = new Map<string, ZipEntry>();
  let end = 0;
  for (const { offset, ...entry } of listed.sort((a, b) => a.offset - b.offset)) {
    if (signal.aborted) throw new BackupError('cancelled');
    // Entries that share bytes let a small file unpack to a huge one.
    if (offset < end) throw unsafe();
    const begin = await contentStart(file, { ...entry, offset });
    end = begin + entry.packed;
    if (end > directory.start) throw damaged();
    entries.set(entry.path, { ...entry, begin });
  }
  return entries;
}

async function* packedPieces(file: Blob, { begin, packed, method }: ZipEntry, signal: AbortSignal) {
  const piece = method === stored ? storedPieceBytes : packedPieceBytes;
  for (let at = begin; at < begin + packed; at += piece) {
    if (signal.aborted) throw new BackupError('cancelled');
    yield await readBytes(file, at, Math.min(at + piece, begin + packed));
  }
}

async function* inflate(pieces: AsyncGenerator<Bytes>): AsyncGenerator<Bytes> {
  let failure: unknown;
  const source = new ReadableStream<Bytes>({
    async pull(controller) {
      try {
        const { value, done } = await pieces.next();
        if (done) controller.close();
        else controller.enqueue(value);
      } catch (error) {
        failure = error;
        throw error;
      }
    },
  });
  const reader = source.pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return;
      yield value;
    }
  } catch (cause) {
    throw failure ?? new BackupError('damaged', { cause });
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}

/** The content of one entry, piece by piece. Fails when it is longer or shorter than promised, or its checksum differs. */
export async function* readEntry(file: Blob, entry: ZipEntry, signal: AbortSignal): AsyncGenerator<Bytes> {
  const crc = await createCRC32();
  crc.init();
  let size = 0;
  const pieces = packedPieces(file, entry, signal);
  for await (const piece of entry.method === stored ? pieces : inflate(pieces)) {
    size += piece.byteLength;
    if (size > entry.size) throw damaged();
    crc.update(piece);
    yield piece;
  }
  if (size !== entry.size || Number.parseInt(crc.digest('hex'), 16) !== entry.crc) throw damaged();
}
