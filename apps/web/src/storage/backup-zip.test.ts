import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, test, vi } from 'vitest';
import { BackupError } from './backup-error';
import { readEntry, readZip } from './backup-zip-read';
import { zipWriter } from './backup-zip-write';
import type { Bytes } from './backup-zip-write';

const limits = { entries: 100_000, directoryBytes: 64_000_000 };
const live = new AbortController().signal;
const encode = (text: string) => new TextEncoder().encode(text);
async function* pieces(...parts: Bytes[]) { yield* parts; }

type File = { path: string; content: string; compress?: boolean };

async function makeZip(files: File[], zip64From?: number): Promise<Bytes> {
  const parts: Bytes[] = [];
  const zip = zipWriter({ write: async (bytes) => { parts.push(bytes.slice()); } }, new Date(2026, 11, 26, 12), zip64From === undefined ? {} : { zip64From });
  for (const { path, content, compress = false } of files) {
    const bytes = encode(content);
    zip.list(await zip.add(path, pieces(bytes), { compress, size: bytes.length }));
  }
  const size = await zip.finish();
  const whole = new Uint8Array(await new Blob(parts).arrayBuffer());
  expect(whole.length).toBe(size);
  return whole;
}

async function readAll(bytes: Bytes) {
  const file = new Blob([bytes]);
  const found: Record<string, string> = {};
  for (const [path, entry] of await readZip(file, limits, live)) {
    const parts: Bytes[] = [];
    for await (const part of readEntry(file, entry, live)) parts.push(part.slice());
    found[path] = await new Blob(parts).text();
  }
  return found;
}

const problemOf = (run: Promise<unknown>) => run.then(() => 'fine', (error: unknown) => (error instanceof BackupError ? error.problem : String(error)));

const files: File[] = [
  { path: 'originals/a.pdf', content: 'stored content' },
  { path: 'records/books.jsonl', content: 'line of a record\n'.repeat(5000), compress: true },
  { path: 'empty', content: '' },
];
const contents = Object.fromEntries(files.map(({ path, content }) => [path, content]));

/** Changes one field of every header with this signature. */
function patch(bytes: Bytes, signature: number, change: (view: DataView, at: number) => void) {
  const copy = bytes.slice();
  const view = new DataView(copy.buffer);
  for (let at = 0; at + 4 <= copy.length; at += 1) if (view.getUint32(at, true) === signature) change(view, at);
  return copy;
}
const central = 0x02014b50;
const end = 0x06054b50;

// Large archives and another program take long on a busy computer.
vi.setConfig({ testTimeout: 60_000 });

describe('the ZIP archive', () => {
  test('gives back what was written', async () => {
    expect(await readAll(await makeZip(files))).toEqual(contents);
    expect(await readAll(await makeZip([]))).toEqual({});
  });

  test('uses the large format for sizes, places and counts that do not fit', async () => {
    const bytes = await makeZip(files, 10);
    expect(await readAll(bytes)).toEqual(contents);
    expect(Buffer.from(bytes).includes(Buffer.from([0x50, 0x4b, 6, 6]))).toBe(true);
  });

  test('holds more than 65,535 files', async () => {
    const parts: Bytes[] = [];
    const zip = zipWriter({ write: async (bytes) => { parts.push(bytes); } }, new Date());
    const entry = await zip.add('a', pieces());
    for (let index = 0; index < 66_000; index += 1) zip.list({ ...entry, path: `f${index}` });
    await zip.finish();
    // Every entry has the same place here, so the reader gets as far as the first one and refuses.
    expect(await problemOf(readZip(new Blob(parts), limits, live))).toBe('unsafe');
    expect(await problemOf(readZip(new Blob(parts), { ...limits, entries: 65_999 }, live))).toBe('too-large');
  });

  test('leaves out what was not listed', async () => {
    const parts: Bytes[] = [];
    const zip = zipWriter({ write: async (bytes) => { parts.push(bytes); } }, new Date());
    await zip.add('unwanted', pieces(encode('half of a deleted book')));
    zip.list(await zip.add('kept', pieces(encode('kept'))));
    await zip.finish();
    expect(await readAll(new Uint8Array(await new Blob(parts).arrayBuffer()))).toEqual({ kept: 'kept' });
  });

  test.runIf(hasPython())('is read by another program, in both formats', async () => {
    const folder = mkdtempSync(join(tmpdir(), 'zip-'));
    try {
      for (const from of [undefined, 10]) {
        const path = join(folder, `${from}.zip`);
        writeFileSync(path, await makeZip(files, from));
        const script = 'import sys,zipfile,json\nz=zipfile.ZipFile(sys.argv[1])\nassert z.testzip() is None\nprint(json.dumps({n:z.read(n).decode() for n in z.namelist()}))';
        expect(JSON.parse(execFileSync('python', ['-I', '-c', script, path], { encoding: 'utf8' }))).toEqual(contents);
      }
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });
});

function hasPython() {
  try {
    return execFileSync('python', ['--version'], { encoding: 'utf8' }).startsWith('Python 3');
  } catch {
    return false;
  }
}

describe('a hostile archive', () => {
  const named = (path: string) => makeZip([{ path, content: 'x' }]);

  test.each(['../outside', 'a/../../b', '/etc/passwd', 'C:/windows', 'a\\b', 'a//b', './a', 'a/', '..', 'a/./b', 'nul\0', 'ü', 'a b'])(
    'with the path %j is refused', async (path) => {
      expect(await problemOf(readZip(new Blob([await named(path)]), limits, live))).toBe('unsafe');
    });

  test('with one name twice is refused, also in other capitals', async () => {
    for (const second of ['a', 'A']) {
      const bytes = await makeZip([{ path: 'a', content: '1' }, { path: second, content: '2' }]);
      expect(await problemOf(readAll(bytes))).toBe('unsafe');
    }
  });

  test('with a link, a folder or a device is refused', async () => {
    for (const kind of [0o120777, 0o040755, 0o020644]) {
      const bytes = patch(await named('a'), central, (view, at) => view.setUint32(at + 38, kind * 0x10000, true));
      expect(await problemOf(readAll(bytes))).toBe('unsafe');
    }
  });

  test('with encryption or an unknown method is refused', async () => {
    const bytes = await named('a');
    expect(await problemOf(readAll(patch(bytes, central, (view, at) => view.setUint16(at + 8, 1, true))))).toBe('unsafe');
    expect(await problemOf(readAll(patch(bytes, central, (view, at) => view.setUint16(at + 10, 14, true))))).toBe('unsafe');
  });

  test('with entries that share bytes is refused', async () => {
    const bytes = await makeZip([{ path: 'a', content: 'same' }, { path: 'b', content: 'same' }]);
    let first = -1;
    const shared = patch(bytes, central, (view, at) => {
      if (first === -1) first = view.getUint32(at + 42, true);
      else view.setUint32(at + 42, first, true);
    });
    expect(await problemOf(readAll(shared))).toBe('unsafe');
  });

  test('with another name in front of the content than in the list is refused', async () => {
    const bytes = await named('abc');
    bytes[30] = 'x'.charCodeAt(0);
    expect(await problemOf(readAll(bytes))).toBe('unsafe');
  });

  test('that unpacks to more or less than it says is refused before it fills the memory', async () => {
    const bomb = await makeZip([{ path: 'a', content: '0'.repeat(50_000_000), compress: true }]);
    expect(bomb.length).toBeLessThan(60_000);
    const small = patch(bomb, central, (view, at) => view.setUint32(at + 24, 1000, true));
    const file = new Blob([small]);
    const entry = (await readZip(file, limits, live)).get('a')!;
    let received = 0;
    expect(await problemOf((async () => { for await (const part of readEntry(file, entry, live)) received += part.length; })())).toBe('damaged');
    expect(received).toBeLessThan(1001);
    const long = patch(bomb, central, (view, at) => view.setUint32(at + 24, 50_000_001, true));
    expect(await problemOf(readAll(long))).toBe('damaged');
  });

  test('with a wrong checksum or changed bytes is refused', async () => {
    const bytes = await makeZip(files);
    expect(await problemOf(readAll(patch(bytes, central, (view, at) => view.setUint32(at + 16, 7, true))))).toBe('damaged');
    const changed = bytes.slice();
    changed[30 + 'originals/a.pdf'.length + 2]! ^= 1;
    expect(await problemOf(readAll(changed))).toBe('damaged');
  });

  test('that ends early is refused at every length', async () => {
    const bytes = await makeZip(files);
    for (let length = 0; length < bytes.length; length += 7) {
      expect(await problemOf(readAll(bytes.slice(0, length)))).toBe(length < 4 ? 'not-a-backup' : 'damaged');
    }
  });

  test('with a huge count, or bytes in front, is refused', async () => {
    const bytes = await makeZip(files);
    expect(await problemOf(readAll(patch(bytes, end, (view, at) => { view.setUint16(at + 8, 60_000, true); view.setUint16(at + 10, 60_000, true); })))).toBe('damaged');
    expect(await problemOf(readAll(new Uint8Array([...encode('MZ, a program'), ...bytes])))).toBe('damaged');
    const large = await makeZip(files, 10);
    expect(await problemOf(readAll(patch(large, 0x06064b50, (view, at) => { view.setBigUint64(at + 24, 1n << 60n, true); view.setBigUint64(at + 32, 1n << 60n, true); })))).toBe('damaged');
  });

  test('and any single changed byte never gives other content', async () => {
    const bytes = await makeZip(files.slice(0, 1));
    for (let at = 0; at < bytes.length; at += 1) {
      const changed = bytes.slice();
      changed[at]! ^= 0xff;
      const found = await readAll(changed).catch(() => null);
      if (found) expect(found).toEqual({ 'originals/a.pdf': 'stored content' });
    }
  });
});
