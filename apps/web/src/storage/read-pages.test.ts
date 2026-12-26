import { readFileSync } from 'node:fs';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { SourcePage } from '../document/model';
import { readPages } from './read-pages';
import type { PageProgress } from './read-pages';

const recognize = vi.hoisted(() => vi.fn((_page: unknown, source: unknown) => Promise.resolve(source)));
vi.mock('../ocr/recognize-page', () => ({ recognizeSourcePage: recognize }));

// In Node, the extraction waits for fonts that never load.
vi.setConfig({ testTimeout: 30_000 });

let pdf: PDFDocumentProxy;
let close: () => Promise<void>;
beforeAll(async () => {
  const data = new Uint8Array(readFileSync(new URL('../../public/fixtures/novel.pdf', import.meta.url)));
  const task = getDocument({ data, verbosity: 0, fontExtraProperties: true, disableFontFace: true });
  pdf = await task.promise as unknown as PDFDocumentProxy;
  close = () => task.destroy();
});
afterAll(() => close());

type Options = Partial<Parameters<typeof readPages>[0]> & { pages: readonly number[] };

async function read(options: Options) {
  const log: string[] = [];
  const progress: PageProgress[] = [];
  const run = readPages({
    open: async () => ({ pdf, isHeavy: () => false }), firstDone: 0, signal: new AbortController().signal,
    keep: { save: async (pageIndex, { page, failed }) => { log.push(`save ${pageIndex}${failed ? ' failed' : ''}${page.pageIndex === pageIndex ? '' : ' wrong'}`); } },
    onProgress: (next) => { progress.push(next); }, ...options,
  });
  return { log, progress, run };
}

describe('reading the pages of a PDF', () => {
  it('saves them in order and says which one is read', async () => {
    const { log, progress, run } = await read({ pages: [3, 4, 5], firstDone: 3 });
    await run;
    expect(log).toEqual(['save 3', 'save 4', 'save 5']);
    expect(progress.map(({ done, pageIndex }) => [done, pageIndex])).toEqual(expect.arrayContaining([[3, 3], [4, 4], [5, 5]]));
    expect(progress.every(({ total, pageCount, done }) => total === 6 && pageCount === 13 && done < 6)).toBe(true);
  });

  it('takes pages that are up to date over at their turn, without reading them', async () => {
    const log: string[] = [];
    recognize.mockClear();
    const { run } = await read({
      pages: [0, 1, 2, 3, 4, 5],
      keep: {
        isKept: async (pageIndex) => pageIndex === 0 || pageIndex === 2 || pageIndex === 3 || pageIndex === 5,
        keepOld: async (pageIndex) => { log.push(`keep ${pageIndex}`); },
        save: async (pageIndex) => { log.push(`save ${pageIndex}`); },
      },
    });
    await run;
    expect(log).toEqual(['keep 0', 'save 1', 'keep 2', 'keep 3', 'save 4', 'keep 5']);
    expect(recognize.mock.calls.map(([, source]) => (source as SourcePage).pageIndex)).toEqual([1, 4]);
  });

  it('opens the file again when too much of it is held, and reads no page twice', async () => {
    recognize.mockClear();
    let opened = 0;
    let since = 0;
    const saved: number[] = [];
    const { run } = await read({
      pages: [0, 1, 2, 3, 4, 5, 6],
      open: async () => {
        opened += 1;
        since = 0;
        return { pdf, isHeavy: () => since >= 2 };
      },
      keep: { save: async (pageIndex) => { since += 1; saved.push(pageIndex); } },
    });
    await run;
    expect(saved).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(recognize).toHaveBeenCalledTimes(7);
    expect(opened).toBeGreaterThan(1);
  });

  it('reports a page that cannot be read and goes on', async () => {
    recognize.mockImplementationOnce(() => Promise.reject(new Error('No memory')));
    const { log, run } = await read({ pages: [0, 1] });
    await run;
    expect(log).toEqual(['save 0 failed', 'save 1']);
  });

  it('stops at once when it is cancelled, even while a page is recognized', async () => {
    const controller = new AbortController();
    recognize.mockImplementationOnce(() => {
      setTimeout(() => controller.abort(new Error('stopped')), 0);
      return new Promise(() => undefined);
    });
    const { log, run } = await read({ pages: [0, 1, 2], signal: controller.signal });
    await expect(run).rejects.toThrow('stopped');
    expect(log).toEqual([]);
  });

  it('ends when a page cannot be saved', async () => {
    const saved: number[] = [];
    const { run } = await read({
      pages: [0, 1, 2],
      keep: { save: async (pageIndex) => { if (pageIndex === 1) throw new Error('full'); saved.push(pageIndex); } },
    });
    await expect(run).rejects.toThrow('full');
    expect(saved).toEqual([0]);
  });
});
