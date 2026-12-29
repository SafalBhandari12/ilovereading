import { expect, it } from 'vitest';
import { bytesOf, openAsset } from './assets';
import type { StoredAsset } from './library-records';

const cover = { id: 'a', kind: 'cover' as const, bookId: 'b', createdAt: 1 };
const content = async (asset: StoredAsset) => { const { blob } = openAsset(asset); return [blob.type, await blob.text()]; };

it('stores the bytes and the type of a file, never the file itself', async () => {
  const file = await bytesOf(new Blob(['picture'], { type: 'image/webp' }));
  expect(file).toEqual({ bytes: expect.any(ArrayBuffer) as ArrayBuffer, type: 'image/webp' });
  expect(await content({ ...cover, ...file })).toEqual(['image/webp', 'picture']);
  const { blob, ...rest } = openAsset({ ...cover, ...file });
  expect(blob).toBeInstanceOf(Blob);
  expect(rest).toEqual(cover);
});

it('still reads what an older version stored', async () => {
  expect(await content({ ...cover, blob: new Blob(['old'], { type: 'image/jpeg' }) })).toEqual(['image/jpeg', 'old']);
});
