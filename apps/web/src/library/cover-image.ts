import type { PDFDocumentProxy } from 'pdfjs-dist';
import { depthLimit } from '../draw-limit';
import { FileProblem, headerBytes, readPictureHeader } from '../scenes/file-kinds';
import { texts } from './texts';

/** Large enough for a sharp cover on a dense screen. Such a file has about 20 to 60 KB. */
const coverWidth = 420;
const maxCoverHeight = 840;

const ownPicture = { bytes: 40 * 1024 * 1024, pixels: 50_200_000, smallestSide: 64 };

function newCanvas(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  return canvas;
}

/** Safari keeps the memory of a canvas until its size is zero. */
function release(canvas: HTMLCanvasElement) {
  canvas.width = 0;
  canvas.height = 0;
}

const toBlob = (canvas: HTMLCanvasElement, type: string) => new Promise<Blob | null>((resolve) => { canvas.toBlob(resolve, type, .82); });

/** Safari has no WebP encoder and answers with a much larger PNG. */
async function encode(canvas: HTMLCanvasElement) {
  const webp = await toBlob(canvas, 'image/webp');
  return webp?.type === 'image/webp' ? webp : toBlob(canvas, 'image/jpeg');
}

/** An empty page says less about a book than its title does. */
function isBlank(canvas: HTMLCanvasElement) {
  const small = newCanvas(48, 64);
  const context = small.getContext('2d');
  if (!context) return false;
  context.imageSmoothingQuality = 'high';
  context.drawImage(canvas, 0, 0, small.width, small.height);
  const { data } = context.getImageData(0, 0, small.width, small.height);
  release(small);
  const levels = new Array<number>(32).fill(0);
  for (let at = 0; at < data.length; at += 4) {
    const level = ((data[at] ?? 0) * 2 + (data[at + 1] ?? 0) * 5 + (data[at + 2] ?? 0)) >> 6;
    levels[level] = (levels[level] ?? 0) + 1;
  }
  return Math.max(...levels) > data.length / 4 * .997;
}

/** Draws page 1 small. Null when it is empty or cannot be drawn. */
export async function firstPageCover(pdf: PDFDocumentProxy, signal: AbortSignal): Promise<Blob | null> {
  const page = await pdf.getPage(1);
  signal.throwIfAborted();
  const natural = page.getViewport({ scale: 1 });
  const scale = Math.min(coverWidth / natural.width, maxCoverHeight / natural.height);
  if (!Number.isFinite(scale) || scale <= 0) return null;
  const viewport = page.getViewport({ scale });
  const canvas = newCanvas(viewport.width, viewport.height);
  const task = page.render({ canvas, viewport, operationsFilter: depthLimit() });
  const cancel = () => task.cancel();
  signal.addEventListener('abort', cancel, { once: true });
  try {
    await task.promise;
    return isBlank(canvas) ? null : await encode(canvas);
  } finally {
    signal.removeEventListener('abort', cancel);
    page.cleanup();
    release(canvas);
  }
}

/** Checks the reader's own picture by decoding it and draws it again, which also drops camera data. */
export async function ownCover(file: File): Promise<Blob> {
  if (file.size === 0 || file.size > ownPicture.bytes) throw new FileProblem(texts.pictureSize);
  const header = readPictureHeader(new Uint8Array(await file.slice(0, headerBytes).arrayBuffer()));
  // Asked before decoding, which takes 4 bytes for each pixel.
  if (header.width * header.height > ownPicture.pixels) throw new FileProblem(texts.pictureSize);
  if (Math.min(header.width, header.height) < ownPicture.smallestSide) throw new FileProblem(texts.pictureSmall);
  const bitmap = await createImageBitmap(new Blob([file], { type: header.type })).catch(() => {
    throw new FileProblem(texts.pictureDamaged);
  });
  const scale = Math.min(1, coverWidth / bitmap.width, maxCoverHeight / bitmap.height);
  const canvas = newCanvas(bitmap.width * scale, bitmap.height * scale);
  try {
    const context = canvas.getContext('2d');
    if (!context || bitmap.width * bitmap.height > ownPicture.pixels) throw new FileProblem(texts.pictureSize);
    // Transparent parts would turn black in a JPEG file.
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await encode(canvas);
    if (!blob) throw new FileProblem(texts.pictureDamaged);
    return blob;
  } finally {
    bitmap.close();
    release(canvas);
  }
}
