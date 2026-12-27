import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { drawPage, pixelSize, release, wholePage } from './draw-page';
import type { RenderQueue } from './render-queue';
import { texts } from './texts';

const cell = { width: 124, height: 172 };
const picture = { width: 104, height: 136 };
/** Behind every page that is waiting to be read. */
const priority = 1000;
const rushMs = 120;

/** Small pictures of the pages. Only those in sight exist, so 1,000 pages cost as much as ten. */
export function Thumbnails({ pdf, queue, current, turns, onChoose, onClose }: {
  pdf: PDFDocumentProxy;
  queue: RenderQueue;
  current: number;
  turns: number;
  onChoose: (pageIndex: number) => void;
  onClose: () => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  const total = pdf.numPages;
  const [view, setView] = useState({ top: 0, height: 0, columns: 1 });
  const [active, setActive] = useState(current);
  const wantsFocus = useRef(true);
  const rows = Math.ceil(total / view.columns);

  useLayoutEffect(() => {
    const element = list.current;
    if (!element) return;
    const read = () => {
      if (element.clientHeight === 0) return;
      setView({ top: element.scrollTop, height: element.clientHeight, columns: Math.max(1, Math.floor(element.clientWidth / cell.width)) });
    };
    read();
    const observer = new ResizeObserver(read);
    observer.observe(element);
    element.addEventListener('scroll', read, { passive: true });
    return () => {
      observer.disconnect();
      element.removeEventListener('scroll', read);
    };
  }, []);

  // The list follows the pages, unless the keyboard is in it.
  useEffect(() => {
    if (!list.current?.contains(document.activeElement)) setActive(current);
  }, [current]);

  useLayoutEffect(() => {
    const element = list.current;
    if (!element || view.height === 0) return;
    const top = Math.floor(active / view.columns) * cell.height;
    if (top < element.scrollTop) element.scrollTop = top;
    if (top + cell.height > element.scrollTop + view.height) element.scrollTop = top + cell.height - view.height;
  }, [active, view.height, view.columns]);

  useLayoutEffect(() => {
    if (!wantsFocus.current) return;
    const button = list.current?.querySelector<HTMLElement>(`[data-thumbnail="${active}"]`);
    if (!button) return;
    wantsFocus.current = false;
    button.focus({ preventScroll: true });
  });

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    const steps: Record<string, number> = {
      ArrowUp: -view.columns, ArrowDown: view.columns, ArrowLeft: -1, ArrowRight: 1, Home: -total, End: total,
      PageUp: -view.columns * Math.max(1, Math.floor(view.height / cell.height)), PageDown: view.columns * Math.max(1, Math.floor(view.height / cell.height)),
    };
    const step = steps[event.key];
    if (step === undefined || event.ctrlKey || event.metaKey || event.altKey) return;
    event.preventDefault();
    event.stopPropagation();
    wantsFocus.current = true;
    setActive(Math.min(total - 1, Math.max(0, active + step)));
  }

  const firstRow = Math.max(0, Math.floor(view.top / cell.height) - 1);
  const lastRow = Math.min(rows, Math.ceil((view.top + view.height) / cell.height) + 1);
  const shown = Array.from({ length: Math.max(0, lastRow - firstRow) * view.columns }, (_, index) => firstRow * view.columns + index).filter((page) => page < total);
  // The one that Tab reaches must exist also when it was scrolled away.
  const pages = shown.includes(active) ? shown : [...shown, active].sort((a, b) => a - b);

  return (
    <nav className="original-thumbnails" aria-label={texts.thumbnails} onKeyDown={onKeyDown}>
      <div ref={list} className="original-thumbnail-scroll">
        <ol style={{ height: rows * cell.height, width: view.columns * cell.width }}>
          {pages.map((pageIndex) => (
            <li
              key={pageIndex} aria-setsize={total} aria-posinset={pageIndex + 1}
              style={{ top: Math.floor(pageIndex / view.columns) * cell.height, left: (pageIndex % view.columns) * cell.width, width: cell.width, height: cell.height }}
            >
              <button
                type="button" data-thumbnail={pageIndex} tabIndex={pageIndex === active ? 0 : -1}
                aria-label={texts.page(pageIndex + 1)} aria-current={pageIndex === current ? 'page' : undefined}
                onClick={() => {
                  setActive(pageIndex);
                  onChoose(pageIndex);
                }}
              >
                <Thumbnail pdf={pdf} queue={queue} pageIndex={pageIndex} turns={turns} />
                <span>{pageIndex + 1}</span>
              </button>
            </li>
          ))}
        </ol>
      </div>
    </nav>
  );
}

function Thumbnail({ pdf, queue, pageIndex, turns }: { pdf: PDFDocumentProxy; queue: RenderQueue; pageIndex: number; turns: number }) {
  const host = useRef<HTMLSpanElement>(null);
  const drawn = useRef<{ canvas: HTMLCanvasElement; turns: number } | null>(null);

  useEffect(() => {
    if (drawn.current?.turns === turns) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = window.setTimeout(() => {
      queue.add(priority, signal, async () => {
        const page = await pdf.getPage(pageIndex + 1);
        const rotation = (page.rotate + turns * 90) % 360;
        const natural = page.getViewport({ scale: 1, rotation });
        const scale = Math.min(picture.width / natural.width, picture.height / natural.height);
        const [width, height] = [natural.width * scale, natural.height * scale];
        const canvas = await drawPage(page, rotation, wholePage, pixelSize(width, height, Math.min(2, window.devicePixelRatio), 200_000), signal);
        Object.assign(canvas.style, { width: `${width}px`, height: `${height}px` });
        release(drawn.current?.canvas);
        host.current?.append(canvas);
        drawn.current = { canvas, turns };
        page.cleanup();
        // The number below the empty frame still leads to the page, which says what is wrong.
      }).catch(() => undefined);
    }, rushMs);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [pdf, queue, pageIndex, turns]);

  useEffect(() => () => {
    release(drawn.current?.canvas);
    drawn.current = null;
  }, []);

  return <span ref={host} className="original-thumbnail" />;
}
