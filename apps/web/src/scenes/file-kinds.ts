/** The message is written for the user. */
export class FileProblem extends Error {
  override name = 'FileProblem';
}

export type PictureHeader = { type: string; width: number; height: number };

const ascii = (bytes: Uint8Array, from: number, length: number) => String.fromCharCode(...bytes.subarray(from, from + length));

function jpegSize(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 2;
  while (at + 9 < bytes.length) {
    if (bytes[at] !== 0xff) return null;
    const marker = bytes[at + 1] ?? 0;
    // Padding bytes and markers without a length.
    if (marker === 0xff) { at += 1; continue; }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) { at += 2; continue; }
    const isFrame = marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);
    if (isFrame) return { width: view.getUint16(at + 7), height: view.getUint16(at + 5) };
    if (marker === 0xda || marker === 0xd9) return null;
    at += 2 + view.getUint16(at + 2);
  }
  return null;
}

function webpSize(bytes: Uint8Array) {
  if (bytes.length < 30) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const kind = ascii(bytes, 12, 4);
  if (kind === 'VP8 ') return { width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff };
  if (kind === 'VP8L') {
    const bits = view.getUint32(21, true);
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  if (kind !== 'VP8X') return null;
  return { width: (view.getUint32(24, true) & 0xffffff) + 1, height: (view.getUint32(26, true) >>> 8) + 1 };
}

/** The largest picture size named in an AVIF file. A file can hold more than one. */
function avifSize(bytes: Uint8Array) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let size: { width: number; height: number } | null = null;
  for (let at = 12; at + 16 <= bytes.length; at += 1) {
    if (bytes[at] !== 0x69 || ascii(bytes, at, 4) !== 'ispe') continue;
    const width = view.getUint32(at + 8);
    const height = view.getUint32(at + 12);
    if (!size || width * height > size.width * size.height) size = { width, height };
  }
  return size;
}

export const headerBytes = 512 * 1024;

/** Reads type and size from the first bytes, so that a huge picture is refused before it is decoded. */
export function readPictureHeader(bytes: Uint8Array): PictureHeader {
  const damaged = new FileProblem('This picture is damaged and cannot be opened.');
  const found = (type: string, size: { width: number; height: number } | null): PictureHeader => {
    if (!size || size.width < 1 || size.height < 1) throw damaged;
    return { type, ...size };
  };
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return found('image/jpeg', jpegSize(bytes));
  if (ascii(bytes, 0, 8) === '\x89PNG\r\n\x1a\n') {
    if (bytes.length < 24) throw damaged;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    return found('image/png', { width: view.getUint32(16), height: view.getUint32(20) });
  }
  if (ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') return found('image/webp', webpSize(bytes));
  if (ascii(bytes, 4, 4) === 'ftyp') {
    const brands = ascii(bytes, 8, 32);
    if (/avif|avis/.test(brands)) return found('image/avif', avifSize(bytes));
    if (/hei[cfxms]|mif1|msf1/.test(brands)) {
      throw new FileProblem('Browsers cannot open HEIC photos. Save the photo as JPEG and add it again.');
    }
  }
  throw new FileProblem('This is not a picture that can be used here. Choose a JPEG, PNG, WebP or AVIF file.');
}
