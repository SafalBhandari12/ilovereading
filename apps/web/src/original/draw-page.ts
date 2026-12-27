import { AnnotationMode } from 'pdfjs-dist';
import type { PDFPageProxy } from 'pdfjs-dist';
import type { NormBox } from '../document/model';
import { depthLimit } from '../draw-limit';

export const wholePage: NormBox = [0, 0, 1, 1];

/** Side that every browser of the last years can draw, also on phones. */
const maxSide = 4096;
/** Beyond this nobody sees a difference. */
const maxDeviceScale = 3;

const isSmallDevice = () => (
  window.matchMedia('(pointer: coarse)').matches || ((navigator as { deviceMemory?: number }).deviceMemory ?? 8) <= 4
);

/** Pixels that one canvas may have. Each takes four bytes. */
export const pixelLimit = () => (isSmallDevice() ? 3_000_000 : 5_000_000);

export type PixelSize = { width: number; height: number; isSharp: boolean };

/** Pixels for something this large on screen, fewer when the full number would be too many. */
export function pixelSize(cssWidth: number, cssHeight: number, deviceScale: number, limit: number): PixelSize {
  const wanted = Math.min(maxDeviceScale, Math.max(1, deviceScale));
  const allowed = Math.min(maxSide / Math.max(cssWidth, cssHeight), Math.sqrt(limit / (cssWidth * cssHeight)));
  const scale = Math.min(wanted, allowed);
  return {
    width: Math.max(1, Math.round(cssWidth * scale)),
    height: Math.max(1, Math.round(cssHeight * scale)),
    isSharp: scale >= wanted * 0.99,
  };
}

/** Gives the pixels back at once. Browsers otherwise keep them until the canvas is collected, and WebKit runs out. */
export function release(canvas: HTMLCanvasElement | null | undefined) {
  if (!canvas) return;
  canvas.width = 0;
  canvas.height = 0;
  canvas.remove();
}

/** Draws a part of the page, in coordinates of the page as shown, on a canvas of its own. */
export async function drawPage(
  page: PDFPageProxy, rotation: number, [xMin, yMin, xMax]: NormBox, { width, height }: PixelSize, signal: AbortSignal,
): Promise<HTMLCanvasElement> {
  signal.throwIfAborted();
  const natural = page.getViewport({ scale: 1, rotation });
  const scale = width / ((xMax - xMin) * natural.width);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const task = page.render({
    canvas,
    viewport: page.getViewport({
      scale, rotation, offsetX: -xMin * natural.width * scale, offsetY: -yMin * natural.height * scale,
    }),
    // Form entries, comments and stamps are drawn. Scripts and attachments of the file are never touched.
    annotationMode: AnnotationMode.ENABLE,
    operationsFilter: depthLimit(),
  });
  const cancel = () => task.cancel();
  signal.addEventListener('abort', cancel, { once: true });
  try {
    await task.promise;
    signal.throwIfAborted();
    return canvas;
  } catch (error) {
    release(canvas);
    throw error;
  } finally {
    signal.removeEventListener('abort', cancel);
  }
}
