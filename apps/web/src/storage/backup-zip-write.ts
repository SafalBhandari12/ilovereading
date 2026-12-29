import { createCRC32, createSHA256 } from 'hash-wasm';
import { deflated, describedAfter, fields, max16, max32, signature, stored, utf8Names, zip64Extra } from './backup-zip-format';
import type { Method } from './backup-zip-format';

export type Bytes = Uint8Array<ArrayBuffer>;

/** Where the archive goes. The next piece waits until the last one was taken. */
export type ZipSink = {
  write(bytes: Bytes): Promise<void>;
  /** Takes a whole file by reference, where the archive itself is only a list of parts. */
  writeFile?(file: Blob): void;
};

export type WrittenEntry = { path: string; size: number; sha256: string };
type CentralEntry = WrittenEntry & { method: Method; crc: number; packed: number; offset: number };

type AddOptions = {
  compress?: boolean;
  /** Needed for content that may reach 4 GB. */
  size?: number;
  /** The file that the content is read from, for a sink that can refer to it. */
  file?: Blob | undefined;
};

const encoder = new TextEncoder();
const madeByUnix = (3 << 8) | 45;
const plainFile = 0o100644 * 0x10000;

function dosTime(date: Date) {
  const year = Math.max(1980, date.getFullYear());
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1),
    day: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

/**
 * Writes a ZIP archive from front to back, one entry at a time, without going back and without
 * holding more than one piece in memory. `zip64From` exists for tests of the large format.
 */
export function zipWriter(sink: ZipSink, date: Date, { zip64From = max32 } = {}) {
  const entries: CentralEntry[] = [];
  const { time, day } = dosTime(date);
  let offset = 0;

  async function put(bytes: Bytes) {
    await sink.write(bytes);
    offset += bytes.byteLength;
  }

  async function writeContent(chunks: AsyncIterable<Bytes>, { compress = false, file }: AddOptions) {
    const [crc, sha] = await Promise.all([createCRC32(), createSHA256()]);
    crc.init();
    sha.init();
    const start = offset;
    let size = 0;
    async function* hashed() {
      for await (const chunk of chunks) {
        crc.update(chunk);
        sha.update(chunk);
        size += chunk.byteLength;
        yield chunk;
      }
    }
    if (file && sink.writeFile && !compress) {
      for await (const chunk of hashed()) void chunk;
      sink.writeFile(file);
      offset += file.size;
    } else {
      for await (const chunk of compress ? deflate(hashed()) : hashed()) await put(chunk);
    }
    return { size, packed: offset - start, crc: Number.parseInt(crc.digest('hex'), 16), sha256: sha.digest('hex') };
  }

  /**
   * Writes one file. It is part of the archive only after `list`, so content that turns out to be
   * wrong is left out. Its bytes stay in the file without a meaning.
   */
  async function add(path: string, chunks: AsyncIterable<Bytes>, options: AddOptions = {}): Promise<CentralEntry> {
    const name = encoder.encode(path);
    const method = options.compress ? deflated : stored;
    const isLarge = (options.size ?? 0) >= zip64From;
    const start = offset;
    await put(fields(30 + name.length + (isLarge ? 20 : 0))
      .u32(signature.local).u16(isLarge ? 45 : 20).u16(describedAfter | utf8Names).u16(method).u16(time).u16(day)
      .u32(0).u32(isLarge ? max32 : 0).u32(isLarge ? max32 : 0).u16(name.length).u16(isLarge ? 20 : 0)
      .raw(name).raw(isLarge ? fields(20).u16(zip64Extra).u16(16).u64(0).u64(0).bytes : new Uint8Array()).bytes);
    const { size, packed, crc, sha256 } = await writeContent(chunks, options);
    if (!isLarge && Math.max(size, packed) >= max32) throw new RangeError('This entry needs its size in advance.');
    const descriptor = fields(isLarge ? 24 : 16).u32(signature.descriptor).u32(crc);
    await put((isLarge ? descriptor.u64(packed).u64(size) : descriptor.u32(packed).u32(size)).bytes);
    return { path, method, size, packed, crc, sha256, offset: start };
  }

  function centralHeader({ path, method, size, packed, crc, offset: start }: CentralEntry) {
    const name = encoder.encode(path);
    // Only the values that do not fit move to the extra field, always in this order.
    const large = [size, packed, start].filter((value) => value >= zip64From);
    const small = (value: number) => (value >= zip64From ? max32 : value);
    const extra = large.length > 0 ? fields(4 + large.length * 8).u16(zip64Extra).u16(large.length * 8) : null;
    for (const value of large) extra?.u64(value);
    return fields(46 + name.length + (extra?.bytes.length ?? 0))
      .u32(signature.central).u16(madeByUnix).u16(large.length > 0 ? 45 : 20).u16(describedAfter | utf8Names).u16(method).u16(time).u16(day)
      .u32(crc).u32(small(packed)).u32(small(size)).u16(name.length).u16(extra?.bytes.length ?? 0).u16(0).u16(0).u16(0)
      .u32(plainFile).u32(small(start)).raw(name).raw(extra?.bytes ?? new Uint8Array()).bytes;
  }

  /** Writes the directory that makes the archive readable. Returns the size of the whole archive. */
  async function finish() {
    const start = offset;
    for (const entry of entries) await put(centralHeader(entry));
    const size = offset - start;
    const count = entries.length;
    if (count >= max16 || size >= zip64From || start >= zip64From) {
      const end64 = offset;
      await put(fields(56).u32(signature.end64).u64(44).u16(madeByUnix).u16(45).u32(0).u32(0).u64(count).u64(count).u64(size).u64(start).bytes);
      await put(fields(20).u32(signature.locator64).u32(0).u64(end64).u32(1).bytes);
    }
    const small = (value: number) => (value >= zip64From ? max32 : value);
    await put(fields(22).u32(signature.end).u16(0).u16(0).u16(Math.min(count, max16)).u16(Math.min(count, max16)).u32(small(size)).u32(small(start)).u16(0).bytes);
    return offset;
  }

  return { add, list: (entry: CentralEntry) => { entries.push(entry); }, finish };
}

export type ZipWriter = ReturnType<typeof zipWriter>;

/** Compresses without reading ahead more than the browser's own small queue. */
async function* deflate(chunks: AsyncGenerator<Bytes>): AsyncGenerator<Bytes> {
  const source = new ReadableStream<Bytes>({
    async pull(controller) {
      const { value, done } = await chunks.next();
      if (done) controller.close();
      else controller.enqueue(value);
    },
    async cancel() { await chunks.return(undefined); },
  });
  const reader = source.pipeThrough(new CompressionStream('deflate-raw')).getReader();
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) return;
      yield value;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
}
