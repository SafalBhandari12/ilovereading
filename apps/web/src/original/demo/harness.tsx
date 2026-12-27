// Test-only page: the original pages with everything a reader can connect. See serve.ts and tests/original.spec.ts.
import { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { PDFDataRangeTransport } from 'pdfjs-dist';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import '../../style.css';
import './harness.css';
import { extractSourcePage } from '../../document/extract-page';
import type { Locator, ReflowDocument, SourcePage } from '../../document/model';
import { reconstruct } from '../../document/reconstruct';
import { resolveLocator, quoteText } from '../../reflow/locator';
import { openOwnedPdf } from '../../storage/owned-pdf';
import { OriginalView } from '../original-view';
import type { OriginalHighlight, OriginalMark, OriginalPlace, OriginalSettings, OriginalViewProps } from '../types';

const query = new URLSearchParams(location.search);

/** Reads only the parts of the file that PDF.js asks for, as the storage does. */
class BlobTransport extends PDFDataRangeTransport {
  constructor(readonly blob: Blob) { super(blob.size, null); }
  override requestDataRange(begin: number, end: number) {
    void this.blob.slice(begin, end).arrayBuffer().then((bytes) => this.onDataRange(begin, new Uint8Array(bytes)));
  }
}

async function openBlob(blob: Blob) {
  const opened = await openOwnedPdf({ range: new BlobTransport(blob), disableAutoFetch: true, disableStream: true });
  return opened.promise;
}

type State = {
  pdf: PDFDocumentProxy | null; pageIndex: number; highlights: OriginalHighlight[]; marks: OriginalMark[]; place: OriginalPlace | null;
  document: ReflowDocument | null; pages: Map<number, SourcePage> | null; isGone: boolean;
};
type Menu = { kind: 'selection'; locator: Locator; rect: DOMRect; byKeyboard: boolean } | { kind: 'highlight'; id: string; rect: DOMRect; byKeyboard: boolean };

let change: (update: Partial<State>) => void = () => undefined;
let state: State = {
  pdf: null, pageIndex: Number(query.get('page') ?? 1) - 1, highlights: [], marks: [], place: null, document: null, pages: null, isGone: false,
};
let file: Blob | null = null;
const log = { pages: [] as number[], shown: [] as number[][], settings: [] as OriginalSettings[], selections: [] as Locator[], ends: 0, canvases: 0 };

// Counts canvases that were made and never given back.
const live = new Set<WeakRef<HTMLCanvasElement>>();
const create = document.createElement.bind(document);
document.createElement = ((name: string, options?: ElementCreationOptions) => {
  const element = create(name, options);
  if (element instanceof HTMLCanvasElement) live.add(new WeakRef(element));
  return element;
}) as typeof document.createElement;

const api = {
  log,
  state: () => state,
  set: (update: Partial<State>) => change(update),
  open: async (blob: Blob) => {
    file = blob;
    // Not inside the call: `change` would be looked up first, and a file can be chosen before it is set.
    const pdf = await openBlob(blob);
    change({ pdf });
  },
  /** The same file again, as the reader does to free memory. */
  reopen: async () => {
    const old = state.pdf;
    const pdf = file && await openBlob(file);
    if (pdf) change({ pdf });
    void old?.loadingTask.destroy();
  },
  /** Reads the text of all pages, with recognition for scans when asked for. */
  prepare: async (recognizes = false) => {
    const pages = new Map<number, SourcePage>();
    const { signal } = new AbortController();
    const { recognizeSourcePage } = recognizes ? await import('../../ocr/recognize-page') : { recognizeSourcePage: null };
    for (let index = 0; index < state.pdf!.numPages; index += 1) {
      const page = await state.pdf!.getPage(index + 1);
      const read = await extractSourcePage(page, signal);
      pages.set(index, recognizeSourcePage ? await recognizeSourcePage(page, read, signal) : read);
    }
    const text = reconstruct([...pages.values()]);
    change({ document: text, pages });
    return text.blocks.length;
  },
  resolve: (locator: Locator) => {
    const found = state.document && resolveLocator(state.document, locator);
    return found && { status: found.status, text: found.status === 'unresolved' ? null : quoteText(state.document!, found.ranges) };
  },
  /** Pixels of all canvases that still hold some. */
  pixels: () => [...live].reduce((sum, reference) => {
    const canvas = reference.deref();
    return sum + (canvas ? canvas.width * canvas.height : 0);
  }, 0),
};
declare global { interface Window { originalDemo: typeof api } }

function Demo() {
  const [, render] = useState(0);
  const [menu, setMenu] = useState<Menu | null>(null);
  useEffect(() => {
    change = (update) => { state = { ...state, ...update }; render((count) => count + 1); };
    window.originalDemo = api;
    const fixture = query.get('fixture');
    if (fixture) void fetch(`/fixtures/${fixture}`).then((response) => response.blob()).then(api.open);
  }, []);
  const { pages } = state;
  const pageText = useCallback(async (pageIndex: number) => pages?.get(pageIndex), [pages]);
  const onSelection = useCallback((locator: Locator, rect: DOMRect, byKeyboard: boolean) => {
    log.selections.push(locator);
    setMenu({ kind: 'selection', locator, rect, byKeyboard });
  }, []);
  const onHighlight = useCallback((id: string, rect: DOMRect, byKeyboard: boolean) => setMenu({ kind: 'highlight', id, rect, byKeyboard }), []);

  const full: Partial<OriginalViewProps> = {
    document: state.document, pageText, marks: state.marks, place: state.place, onSelection, onHighlight,
    onSelectionEnd: () => { log.ends += 1; setMenu((previous) => (previous?.kind === 'selection' ? null : previous)); },
    onPagesShown: (shown) => log.shown.push([...shown]), onSettings: (settings) => log.settings.push(settings),
  };
  return (
    <main className="demo" style={{ maxInlineSize: 'none', padding: 0, colorScheme: query.has('dark') ? 'dark' : 'light' }}>
      <header className="demo-bar">
        <input type="file" aria-label="Open" onChange={({ target: { files } }) => { if (files?.[0]) void api.open(files[0]); }} />
      </header>
      {state.pdf && !state.isGone && (
        <OriginalView
          pdf={state.pdf} pageIndex={state.pageIndex} startsLarge={query.has('large')} highlights={state.highlights}
          onStarted={() => undefined}
          onPage={(pageIndex) => { log.pages.push(pageIndex); change({ pageIndex }); }} {...full}
        />
      )}
      {menu && (
        <div className="demo-menu" role="toolbar" aria-label="Menu" style={{ left: Math.max(8, menu.rect.left), top: Math.max(8, menu.rect.top - 54) }} onMouseDown={(event) => event.preventDefault()}>
          {menu.kind === 'selection' ? (
            <button
              type="button" ref={(button) => { if (menu.byKeyboard) button?.focus(); }}
              onClick={() => {
                const id = `h${state.highlights.length + 1}`;
                const boxes = menu.locator.source.flatMap(({ pageIndex, boxes }) => boxes.map((box) => ({ id, pageIndex, box, text: menu.locator.quote.exact, color: 'green' as const })));
                change({ highlights: [...state.highlights, ...boxes] });
                document.getSelection()?.removeAllRanges();
                setMenu(null);
              }}
            >
              Highlight
            </button>
          ) : <button type="button" onClick={() => { change({ highlights: state.highlights.filter(({ id }) => id !== menu.id) }); setMenu(null); }}>Remove</button>}
        </div>
      )}
    </main>
  );
}

const root = document.getElementById('root');
if (root) createRoot(root).render(<Demo />);
