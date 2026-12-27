import { FileProblem, headerBytes, readPictureHeader } from './file-kinds';
import { cleanName } from './settings';
import type { OwnPicture } from './settings';

export const pictureLimits = {
  bytes: 40 * 1024 * 1024,
  /** Enough for a 50 megapixel phone camera. Decoding takes 4 bytes for each pixel. */
  pixels: 50_200_000,
  smallestSide: 64,
  /** Longest side that is stored. */
  storedSide: 2560,
};

const megapixels = (pixels: number) => Math.round(pixels / 1_000_000);

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number) {
  return new Promise<Blob | null>((resolve) => { canvas.toBlob(resolve, type, quality); });
}

/** The mean colour. It stands in for the picture while that loads. */
function meanColor(canvas: HTMLCanvasElement) {
  const small = document.createElement('canvas');
  small.width = 8;
  small.height = 8;
  const context = small.getContext('2d');
  if (!context) return '#3a3a3a';
  context.drawImage(canvas, 0, 0, 8, 8);
  const { data } = context.getImageData(0, 0, 8, 8);
  return `#${[0, 1, 2].map((channel) => {
    let sum = 0;
    for (let at = channel; at < data.length; at += 4) sum += data[at] ?? 0;
    return Math.round(sum / 64).toString(16).padStart(2, '0');
  }).join('')}`;
}

/**
 * Checks a picture by decoding it, then draws it again at a bounded size. The new file has no
 * camera data such as the place where a photo was taken.
 */
export async function preparePicture(file: File, id: string): Promise<{ details: OwnPicture; blob: Blob }> {
  if (file.size === 0) throw new FileProblem('This file is empty.');
  if (file.size > pictureLimits.bytes) {
    throw new FileProblem(`This picture is larger than ${pictureLimits.bytes / 1024 / 1024} MB. Choose a smaller file.`);
  }
  const header = readPictureHeader(new Uint8Array(await file.slice(0, headerBytes).arrayBuffer()));
  if (header.width * header.height > pictureLimits.pixels) {
    throw new FileProblem(`This picture has ${megapixels(header.width * header.height)} megapixels. The limit is ${megapixels(pictureLimits.pixels)}.`);
  }
  if (Math.min(header.width, header.height) < pictureLimits.smallestSide) {
    throw new FileProblem(`This picture is too small. Each side needs at least ${pictureLimits.smallestSide} pixels.`);
  }
  // The type comes from the content, so a misleading file name has no effect.
  const bitmap = await createImageBitmap(new Blob([file], { type: header.type })).catch(() => {
    throw new FileProblem(header.type === 'image/avif'
      ? 'This browser cannot open this AVIF picture. Save it as JPEG and add it again.'
      : 'This picture is damaged and cannot be opened.');
  });
  const canvas = document.createElement('canvas');
  try {
    if (bitmap.width * bitmap.height > pictureLimits.pixels) throw new FileProblem('This picture is too large.');
    const scale = Math.min(1, pictureLimits.storedSide / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (!context) throw new FileProblem('There is not enough memory to prepare this picture.');
    // Transparent parts would otherwise turn black in a JPEG file.
    context.fillStyle = '#2b2b2b';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    let blob = await toBlob(canvas, 'image/webp', 0.84);
    // Safari has no WebP encoder and answers with a much larger PNG.
    if (blob?.type !== 'image/webp') blob = await toBlob(canvas, 'image/jpeg', 0.86);
    if (!blob) throw new FileProblem('There is not enough memory to prepare this picture.');
    const name = cleanName(file.name.replace(/\.[^.]*$/, ''), 'My picture');
    return { details: { id, kind: 'picture', name, width: canvas.width, height: canvas.height, color: meanColor(canvas) }, blob };
  } finally {
    bitmap.close();
    // Safari keeps the memory of a canvas until its size is zero.
    canvas.width = 0;
    canvas.height = 0;
  }
}
