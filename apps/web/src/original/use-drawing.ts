import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { NormBox } from '../document/model';
import { drawPage, pixelLimit, pixelSize, release, wholePage } from './draw-page';
import type { RenderQueue } from './render-queue';
import { texts } from './texts';

/** Zooming goes through many sizes. Only the one it stops at is drawn, and until then the old picture is stretched. */
const zoomRestMs = 150;
/** The scroll bar was dragged. Pages that rush past are not drawn. */
const rushMs = 150;

const pause = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  const timer = window.setTimeout(resolve, ms);
  signal.addEventListener('abort', () => {
    window.clearTimeout(timer);
    reject(signal.reason as Error);
  }, { once: true });
});

const contains = (outer: NormBox, inner: NormBox) => (
  outer[0] <= inner[0] && outer[1] <= inner[1] && outer[2] >= inner[2] && outer[3] >= inner[3]
);

/** The visible part with some room around it, so that a small movement needs no new drawing. */
function withRoom([xMin, yMin, xMax, yMax]: NormBox): NormBox {
  const [x, y] = [(xMax - xMin) * 0.2, (yMax - yMin) * 0.2];
  return [Math.max(0, xMin - x), Math.max(0, yMin - y), Math.min(1, xMax + x), Math.min(1, yMax + y)];
}

type Drawn = { canvas: HTMLCanvasElement; key: string };

export type DrawingState = 'pending' | 'ready' | 'failed';

/**
 * Two canvases for a page. One holds the whole page with a limited number of pixels. When that is
 * not sharp enough, a second one lies over the part that can be seen. So the memory for a page
 * does not grow with the zoom or with the size of the paper.
 */
export function useDrawing({ pdf, pageIndex, host, width, height, rotation, seen, distance, queue, isFast }: {
  pdf: PDFDocumentProxy;
  pageIndex: number;
  host: RefObject<HTMLElement | null>;
  width: number;
  height: number;
  rotation: number;
  /** The part of the page on screen. Null when it is only near it. */
  seen: NormBox | null;
  /** Pages between this one and the one being read. */
  distance: number;
  queue: RenderQueue;
  isFast: () => boolean;
}) {
  const [state, setState] = useState<DrawingState>('pending');
  const [attempt, setAttempt] = useState(0);
  const base = useRef<Drawn | null>(null);
  const detail = useRef<(Drawn & { area: NormBox }) | null>(null);
  const deviceScale = useDeviceScale();
  const whole = pixelSize(width, height, deviceScale, pixelLimit());
  const urgency = useRef(distance);
  urgency.current = distance;

  const baseKey = `${whole.width} ${whole.height} ${rotation}`;
  useEffect(() => {
    const element = host.current;
    if (!element || base.current?.key === baseKey) return;
    const controller = new AbortController();
    const { signal } = controller;
    if (base.current && !base.current.key.endsWith(` ${rotation}`)) {
      release(base.current.canvas);
      base.current = null;
      setState('pending');
    }
    void (async () => {
      if (base.current) await pause(zoomRestMs, signal);
      else if (isFast()) await pause(rushMs, signal);
      await queue.add(urgency.current, signal, async () => {
        const page = await pdf.getPage(pageIndex + 1);
        const canvas = await drawPage(page, rotation, wholePage, whole, signal);
        canvas.setAttribute('role', 'img');
        canvas.setAttribute('aria-label', texts.area(pageIndex + 1));
        canvas.dataset.drawn = 'true';
        canvas.className = 'original-canvas';
        element.prepend(canvas);
        release(base.current?.canvas);
        base.current = { canvas, key: baseKey };
        // Decoded pictures are as large as the canvas. They are only worth keeping for a closer look.
        if (whole.isSharp) page.cleanup();
      });
      setState('ready');
    })().catch(async () => {
      // The file is closed a moment before the one that replaces it arrives here.
      await pause(100, signal);
      setState((previous) => (base.current ? previous : 'failed'));
    }).catch(() => undefined);
    return () => controller.abort();
  // `whole` is described by `baseKey`.
  }, [pdf, pageIndex, host, baseKey, attempt, queue]);

  const wanted = seen && !whole.isSharp && state === 'ready' ? withRoom(seen) : null;
  const detailKey = `${width} ${rotation} ${deviceScale}`;
  const seenKey = seen?.map((side) => side.toFixed(3)).join(' ');
  useEffect(() => {
    const element = host.current;
    if (!wanted || !element) {
      if (whole.isSharp) {
        release(detail.current?.canvas);
        detail.current = null;
      }
      return;
    }
    if (detail.current?.key === detailKey && contains(detail.current.area, seen!)) return;
    const controller = new AbortController();
    const { signal } = controller;
    void (async () => {
      await pause(detail.current ? zoomRestMs : 0, signal);
      await queue.add(urgency.current, signal, async () => {
        const page = await pdf.getPage(pageIndex + 1);
        const [xMin, yMin, xMax, yMax] = wanted;
        const size = pixelSize((xMax - xMin) * width, (yMax - yMin) * height, deviceScale, pixelLimit());
        const canvas = await drawPage(page, rotation, wanted, size, signal);
        canvas.className = 'original-detail';
        canvas.setAttribute('aria-hidden', 'true');
        Object.assign(canvas.style, {
          left: `${xMin * 100}%`, top: `${yMin * 100}%`, width: `${(xMax - xMin) * 100}%`, height: `${(yMax - yMin) * 100}%`,
        });
        element.append(canvas);
        release(detail.current?.canvas);
        detail.current = { canvas, key: detailKey, area: wanted };
      });
      // The whole page is there already, only less sharp. That is no error to report.
    })().catch(() => undefined);
    return () => controller.abort();
  }, [pdf, pageIndex, host, detailKey, seenKey, state, whole.isSharp, queue]);

  useEffect(() => () => {
    release(base.current?.canvas);
    release(detail.current?.canvas);
    base.current = null;
    detail.current = null;
  }, []);
  // What the file holds of this page goes with it. A file that was closed meanwhile throws at once.
  useEffect(() => () => {
    (async () => (await pdf.getPage(pageIndex + 1)).cleanup())().catch(() => undefined);
  }, [pdf, pageIndex]);

  const retry = () => {
    setState('pending');
    setAttempt((count) => count + 1);
  };
  return { state, retry };
}

/** Changes when the browser zoom changes or the window moves to another screen. */
function useDeviceScale() {
  const [scale, setScale] = useState(window.devicePixelRatio);
  useEffect(() => {
    const query = window.matchMedia(`(resolution: ${scale}dppx)`);
    const read = () => setScale(window.devicePixelRatio);
    query.addEventListener('change', read);
    return () => query.removeEventListener('change', read);
  }, [scale]);
  return scale;
}
