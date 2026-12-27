import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FileProblem, readPictureHeader, readSoundType } from './file-kinds';

const bytes = (...parts: (string | number[])[]) => Uint8Array.from(parts.flatMap((part) => typeof part === 'string' ? [...part].map((letter) => letter.charCodeAt(0)) : part));
const problem = (work: () => unknown) => {
  try { work(); } catch (cause) { if (cause instanceof FileProblem) return cause.message; throw cause; }
  return null;
};
const png = (width: number[], height: number[]) => bytes([0x89], 'PNG\r\n', [0x1a, 0x0a, 0, 0, 0, 13], 'IHDR', width, height, [8, 6, 0, 0, 0]);

describe('pictures', () => {
  it('reads the size of a real WebP file', () => {
    const file = new Uint8Array(readFileSync(new URL('./art/rain-small.webp', import.meta.url)));
    expect(readPictureHeader(file)).toEqual({ type: 'image/webp', width: 320, height: 200 });
  });

  it('reads lossless and extended WebP', () => {
    // 14 bits each for width and height minus one.
    expect(readPictureHeader(bytes('RIFF', [0, 0, 0, 0], 'WEBPVP8L', [0, 0, 0, 0, 0x2f, 0x2b, 0xc1, 0x95, 0], new Array<number>(8).fill(0))))
      .toEqual({ type: 'image/webp', width: 300, height: 600 });
    expect(readPictureHeader(bytes('RIFF', [0, 0, 0, 0], 'WEBPVP8X', [10, 0, 0, 0, 0, 0, 0, 0, 0xff, 0x03, 0, 0xff, 0x01, 0])))
      .toEqual({ type: 'image/webp', width: 1024, height: 512 });
  });

  it('reads PNG and JPEG', () => {
    expect(readPictureHeader(png([0, 0, 4, 0], [0, 0, 2, 0]))).toEqual({ type: 'image/png', width: 1024, height: 512 });
    const jpeg = bytes([0xff, 0xd8, 0xff, 0xe0, 0, 4, 1, 1, 0xff, 0xff, 0xc4, 0, 3, 0, 0xff, 0xc2, 0, 17, 8, 0x02, 0x58, 0x03, 0x20, 3, 0, 0, 0]);
    expect(readPictureHeader(jpeg)).toEqual({ type: 'image/jpeg', width: 800, height: 600 });
  });

  it('takes the largest size in an AVIF file', () => {
    const size = (width: number, height: number) => bytes('ispe', [0, 0, 0, 0, 0, 0, width, 0, 0, 0, height, 0]);
    const file = bytes([0, 0, 0, 28], 'ftypavif', new Array<number>(20).fill(0), [...size(1, 1)], [...size(8, 4)], [0, 0, 0, 0]);
    expect(readPictureHeader(file)).toEqual({ type: 'image/avif', width: 2048, height: 1024 });
  });

  it.each([
    ['an SVG drawing', bytes('<svg xmlns="http://www.w3.org/2000/svg">'), /not a picture/],
    ['a web page', bytes('<!doctype html><script>'), /not a picture/],
    ['a GIF', bytes('GIF89a'), /not a picture/],
    ['an empty file', new Uint8Array(), /not a picture/],
    ['a HEIC photo', bytes([0, 0, 0, 24], 'ftypheic', [0, 0, 0, 0], 'mif1heic'), /HEIC/],
    ['a cut off JPEG', bytes([0xff, 0xd8, 0xff, 0xe0, 0, 4]), /damaged/],
    ['a cut off PNG', bytes([0x89], 'PNG\r\n', [0x1a, 0x0a]), /damaged/],
    ['a picture without a size', png([0, 0, 0, 0], [0, 0, 2, 0]), /damaged/],
  ])('refuses %s', (_, file, message) => {
    expect(problem(() => readPictureHeader(file))).toMatch(message);
  });
});

describe('sounds', () => {
  it.each([
    ['audio/mpeg', bytes('ID3', [3, 0])], ['audio/mpeg', bytes([0xff, 0xfb, 0x90, 0x64])], ['audio/aac', bytes([0xff, 0xf1, 0x50, 0x80])],
    ['audio/wav', bytes('RIFF', [0, 0, 0, 0], 'WAVE')], ['audio/ogg', bytes('OggS')], ['audio/flac', bytes('fLaC')],
    ['audio/mp4', bytes([0, 0, 0, 24], 'ftypM4A ')], ['audio/webm', bytes([0x1a, 0x45, 0xdf, 0xa3])],
  ])('knows %s', (type, file) => expect(readSoundType(file)).toBe(type));

  it.each([['a web page', bytes('<html>')], ['a JPEG', bytes([0xff, 0xd8, 0xff, 0xe0])], ['a WebP picture', bytes('RIFF', [0, 0, 0, 0], 'WEBP')], ['nothing', new Uint8Array()]])(
    'refuses %s', (_, file) => expect(problem(() => readSoundType(file))).toMatch(/not a sound/));
});
