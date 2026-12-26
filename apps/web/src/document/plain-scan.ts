import { OPS } from 'pdfjs-dist';
import type { PageViewport, PDFPageProxy } from 'pdfjs-dist';
import type { Matrix, OperatorList, Painted } from './read-operators.ts';

type Layer = { picture: string; matrix: Matrix };

/** Scanners cut a page into a few strips. Hundreds of pictures are something else. */
const maxLayers = 40;

/** Everything that a page may do besides showing its scan. None of it leaves a mark on the paper. */
const silentOperators = new Set<number>([
  OPS.dependency, OPS.save, OPS.restore, OPS.transform, OPS.paintImageXObject, OPS.paintFormXObjectBegin, OPS.paintFormXObjectEnd,
  OPS.clip, OPS.eoClip, OPS.constructPath, OPS.setGState, OPS.setFillRGBColor, OPS.setStrokeRGBColor, OPS.setLineWidth,
  OPS.beginMarkedContent, OPS.beginMarkedContentProps, OPS.endMarkedContent, OPS.markPoint, OPS.markPointProps,
  OPS.beginText, OPS.endText, OPS.setTextMatrix, OPS.moveText, OPS.setLeadingMoveText, OPS.nextLine, OPS.setLeading, OPS.setFont,
  OPS.setCharSpacing, OPS.setWordSpacing, OPS.setHScale, OPS.setTextRise, OPS.setTextRenderingMode, OPS.showText,
]);

/** Whether the settings leave a picture as it is in the file: no transparency, no mask and no blending. */
const isPlainState = (entries: unknown) => Array.isArray(entries) && entries.every((entry: unknown) => {
  const [name, value] = Array.isArray(entry) ? entry as unknown[] : [];
  if (name === 'ca' || name === 'CA') return value === 1;
  if (name === 'SMask') return value === false;
  if (name === 'BM') return value === 'source-over';
  return ['LW', 'LC', 'LJ', 'ML', 'D', 'RI', 'FL', 'Font'].includes(String(name));
});

function isSilent({ fnArray, argsArray }: OperatorList) {
  return fnArray.every((operator, index) => {
    const args = argsArray[index] as unknown[] | null;
    if (operator === OPS.constructPath) return args?.[0] === OPS.endPath;
    return silentOperators.has(operator) && (operator !== OPS.setGState || isPlainState(args?.[0]));
  });
}

/**
 * The pictures of a page that shows nothing else, as most scanned books do. Some of them have the
 * paper in one picture and the ink in another on top of it.
 */
export function findPlainScan(operators: OperatorList, { images, vectors, glyphs, complete }: Painted): Layer[] | null {
  const layers = images.flatMap(({ picture, matrix, missing }) => picture && matrix && !missing ? [{ picture, matrix }] : []);
  if (layers.length === 0 || layers.length > maxLayers || layers.length < images.length || !complete) return null;
  return vectors.length === 0 && !glyphs.some(({ visible }) => visible) && isSilent(operators) ? layers : null;
}

const scans = new WeakMap<PDFPageProxy, readonly Layer[]>();

export function rememberScan(page: PDFPageProxy, layers: readonly Layer[]) {
  scans.set(page, layers);
}

function readBitmap(page: PDFPageProxy, picture: string): CanvasImageSource | null {
  if (!page.objs.has(picture)) return null;
  const { bitmap } = (page.objs.get(picture) ?? {}) as { bitmap?: unknown };
  if (bitmap instanceof ImageBitmap) return bitmap.width > 0 ? bitmap : null;
  return typeof VideoFrame === 'function' && bitmap instanceof VideoFrame && bitmap.format !== null ? bitmap : null;
}

/**
 * Draws a page that is nothing but a scan from the pictures that PDF.js decoded for extraction.
 * Rendering it the usual way decodes them again, which takes most of the time of such a page.
 * Returns false when the page has to be rendered.
 */
export function drawScan(page: PDFPageProxy, canvas: HTMLCanvasElement, viewport: PageViewport) {
  const layers = (scans.get(page) ?? []).map(({ picture, matrix }) => ({ bitmap: readBitmap(page, picture), matrix }));
  const context = canvas.getContext('2d');
  if (!context || layers.length === 0 || layers.some(({ bitmap }) => bitmap === null)) return false;
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  for (const { bitmap, matrix } of layers) {
    context.setTransform(...viewport.transform as [number, number, number, number, number, number]);
    context.transform(...matrix);
    // A picture fills the unit square, and its first row is at the top.
    context.transform(1, 0, 0, -1, 0, 1);
    context.drawImage(bitmap!, 0, 0, 1, 1);
  }
  context.resetTransform();
  return true;
}
