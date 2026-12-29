// Test only: books with invented words, as long and as varied as an ordinary novel.
import type { Block, ReflowDocument, SourcePage, TextRun } from '../../document/model';
import { textVersions } from '../../storage/book-pages';
import { noText, writeLibrary } from '../../storage/library-db';
import type { SavedPage, StoredBook } from '../../storage/library-db';

/** The same numbers on every run. */
function randomFrom(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

const syllables = 'ba be bi bo ca ce co da de di do fa fe fi ga ge go ha he hi la le li lo ma me mi mo na ne ni no pa pe po ra re ri ro sa se si so ta te ti to va ve vi wa we wi'.split(' ');
const common = 'the of and to a in he that it was his with as had for she not at but be on they have him which said from all this her were'.split(' ');

function makeWords(size: number) {
  const random = randomFrom(3);
  return Array.from({ length: size }, () => (
    Array.from({ length: 2 + Math.floor(random() * 3) }, () => syllables[Math.floor(random() * syllables.length)]).join('')
  ));
}

const words = makeWords(24_000);

/** Half of the text is made of a few short words, as in real prose. The rest is rarer the further down the list it stands. */
function makeText(random: () => number, length: number) {
  const text = Array.from({ length }, () => (
    random() < 0.45 ? common[Math.floor(random() ** 2 * common.length)]! : words[Math.floor(random() ** 3 * words.length)]!
  )).join(' ');
  return `${text.charAt(0).toUpperCase()}${text.slice(1)}.`;
}

const wordsPerPage = 350;

export function madeUpDocument(seed: number, pageCount: number): ReflowDocument {
  const random = randomFrom(seed);
  const blocks = Array.from({ length: pageCount * 4 }, (_, index): Block => {
    const isHeading = index % 80 === 0;
    const text = isHeading ? `Chapter ${index / 80 + 1}` : makeText(random, wordsPerPage / 4);
    const lines = text.match(/.{1,60}(?:\s|$)/g) ?? [text];
    let at = 0;
    const sources = lines.map((line, row) => {
      const start = at;
      at += line.length;
      const top = 0.08 + (index % 4) * 0.21 + row * 0.02;
      return { pageIndex: Math.floor(index / 4), bbox: [0.12, top, 0.88, top + 0.016] as const, start, end: at };
    });
    const base = { id: `b${index}`, sources, origin: 'digital', confidence: null } as const;
    return isHeading ? { ...base, type: 'heading', level: 1, text } : { ...base, type: 'paragraph', text };
  });
  return { formatVersion: 1, revisionId: `made-up-${seed}`, blocks, coverage: [] };
}

/** Pages as they come out of a PDF, for a book that goes the whole way to its index. */
export function madeUpPages(seed: number, pageCount: number, sentence = ''): SourcePage[] {
  const random = randomFrom(seed);
  return Array.from({ length: pageCount }, (_, pageIndex) => {
    const lines = makeText(random, wordsPerPage).match(/.{1,62}(?:\s|$)/g) ?? [];
    if (sentence && pageIndex % 5 === 2) lines[4] = sentence;
    const runs = lines.map((line, row): TextRun => ({
      text: line.trimEnd(), origin: 'digital', fontSize: 0.018,
      bbox: [0.12, 0.08 + row * 0.024, 0.12 + line.trimEnd().length * 0.012, 0.098 + row * 0.024],
    }));
    return { pageIndex, width: 420, height: 595, runs, graphics: [], warnings: [] };
  });
}

export function madeUpBook(id: string, name: string, pageCount: number, isPrepared = true, failedPages: number[] = []): StoredBook {
  const text = isPrepared ? { ...textVersions, nextPage: pageCount, savedPages: pageCount, failedPages } : noText;
  return { id, name, fileId: `file-${id}`, store: 'opfs', size: 1000, sha256: `sha-${id}`, addedAt: 1, pageCount, damaged: false, problem: null, text };
}

export function storeBook(book: StoredBook, pages: readonly SourcePage[] = []) {
  return writeLibrary(['books', 'pages'], (transaction) => {
    transaction.objectStore('books').put(book);
    for (const page of pages) {
      transaction.objectStore('pages').put({
        bookId: book.id, pageIndex: page.pageIndex, page, extraction: textVersions.extraction, ocr: null, failed: false,
      } satisfies SavedPage);
    }
  }, 'relaxed');
}
