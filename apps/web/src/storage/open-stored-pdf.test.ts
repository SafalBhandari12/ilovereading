import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { FileStore } from './file-store';
import type { StoredBook } from './library-db';

const { getDocument, onDataRange, terminate, setProblem, book, store } = vi.hoisted(() => ({
  getDocument: vi.fn<(options: Record<string, unknown>) => object>(),
  terminate: vi.fn(),
  setProblem: vi.fn(async () => undefined),
  onDataRange: vi.fn(),
  book: { fileId: 'file', store: 'opfs', size: 100 },
  store: { stat: vi.fn<FileStore['stat']>(), read: vi.fn<FileStore['read']>() },
}));
vi.mock('pdfjs-dist', () => ({
  getDocument,
  GlobalWorkerOptions: {},
  PDFWorker: class { promise = Promise.resolve(); destroy = terminate; },
  PDFDataRangeTransport: class { onDataRange = onDataRange; },
}));
vi.mock('./journal', () => ({ getBook: async () => book as StoredBook, setProblem }));
vi.mock('./stores', () => ({ stores: { opfs: store } }));

import { openPdf } from '../pdf-source';
import { openStoredPdf } from './open-stored-pdf';

type Transport = { requestDataRange(begin: number, end: number): void; abort(): void };

async function transport(options?: Parameters<typeof openStoredPdf>[1]) {
  await openStoredPdf('book', options);
  return getDocument.mock.lastCall?.[0].range as Transport;
}

beforeEach(() => {
  vi.clearAllMocks();
  store.stat.mockResolvedValue({ size: 100 });
  const never = new Promise<never>(() => undefined);
  // PDF.js behaves like this while its worker searches a damaged file.
  getDocument.mockReturnValue({ promise: never, destroy: () => never });
});

afterEach(() => vi.useRealTimers());

it('uses the same security options as openPdf and never fetches the whole file', async () => {
  openPdf(new Uint8Array(1));
  const security = { ...getDocument.mock.lastCall?.[0] };
  delete security.data;
  expect(Object.keys(security).length).toBeGreaterThan(0);
  await openStoredPdf('book');
  expect(getDocument.mock.lastCall?.[0]).toMatchObject({ ...security, disableAutoFetch: true, disableStream: true });
  expect(getDocument.mock.lastCall?.[0]).not.toHaveProperty('data');
});

it('refuses a missing or resized file before PDF.js starts', async () => {
  store.stat.mockResolvedValueOnce(undefined);
  await expect(openStoredPdf('book')).rejects.toMatchObject({ code: 'missing' });
  store.stat.mockResolvedValueOnce({ size: 99 });
  await expect(openStoredPdf('book')).rejects.toMatchObject({ code: 'damaged' });
  expect(getDocument).not.toHaveBeenCalled();
});

it('passes on read failures and ignores results after closing', async () => {
  const onReadError = vi.fn();
  const range = await transport({ onReadError });
  store.read.mockRejectedValueOnce(new DOMException('', 'NotFoundError'));
  range.requestDataRange(0, 64);
  await vi.waitFor(() => expect(onReadError).toHaveBeenCalledWith(expect.objectContaining({ code: 'missing' })));
  expect(onDataRange).toHaveBeenCalledExactlyOnceWith(0, expect.objectContaining({ byteLength: 1 }));

  range.abort();
  store.read.mockResolvedValueOnce(new Uint8Array(64));
  range.requestDataRange(0, 64);
  await Promise.resolve();
  expect(onDataRange).toHaveBeenCalledTimes(1);
});

it('does not blame the PDF when the stored file cannot be read', async () => {
  store.read.mockRejectedValueOnce(new DOMException('', 'NotReadableError'));
  const { promise } = await openStoredPdf('book');
  (getDocument.mock.lastCall?.[0].range as Transport).requestDataRange(0, 64);
  await expect(promise).rejects.toMatchObject({ code: 'io' });
  expect(setProblem).not.toHaveBeenCalled();
});

it('remembers why PDF.js refused a file, but not that a password was wrong', async () => {
  const refuse = (name: string, details = {}) => getDocument.mockReturnValueOnce({
    promise: Promise.reject(Object.assign(new Error(), { name, ...details })), destroy: async () => undefined,
  });
  refuse('PasswordException', { code: 1 });
  await expect((await openStoredPdf('book')).promise).rejects.toMatchObject({ code: 'password' });
  refuse('PasswordException', { code: 2 });
  await expect((await openStoredPdf('book', { password: 'guess' })).promise).rejects.toMatchObject({ code: 'wrong-password' });
  expect(getDocument.mock.lastCall?.[0]).toMatchObject({ password: 'guess' });
  refuse('InvalidPDFException');
  await expect((await openStoredPdf('book')).promise).rejects.toMatchObject({ code: 'unreadable-pdf' });
  expect(setProblem.mock.calls).toEqual([['book', 'file', 'password'], ['book', 'file', 'unreadable-pdf']]);
});

it('closes at once, and ends a worker that does not answer', async () => {
  vi.useFakeTimers();
  const { promise, close } = await openStoredPdf('book');
  const closed = expect(promise).rejects.toMatchObject({ code: 'cancelled' });
  close();
  await closed;
  await vi.advanceTimersByTimeAsync(1000);
  expect(terminate).toHaveBeenCalledOnce();
  expect(setProblem).not.toHaveBeenCalled();
});

it('says when PDF.js holds much of the file', async () => {
  store.stat.mockResolvedValue({ size: 100 });
  const { isHeavy } = await openStoredPdf('book');
  expect(isHeavy()).toBe(false);
  store.read.mockResolvedValueOnce({ byteLength: 65 * 1024 * 1024 } as Uint8Array<ArrayBuffer>);
  (getDocument.mock.lastCall?.[0].range as Transport).requestDataRange(0, 64);
  await vi.waitFor(() => expect(isHeavy()).toBe(true));
});
