import { expect, it } from 'vitest';
import { bytesOf, openAsset } from './assets';
import type { StoredAsset } from './library-records';

const text = { id: 'a', kind: 'text' as const, bookId: 'b', createdAt: 1 };
const content = async (asset: StoredAsset) => { const { blob } = openAsset(asset); return [blob.type, await blob.text()]; };

it('stores the bytes and the type of a file, never the file itself', async () => {
  const file = await bytesOf(new Blob(['words'], { type: 'application/json' }));
  expect(file).toEqual({ bytes: expect.any(ArrayBuffer) as ArrayBuffer, type: 'application/json' });
  expect(await content({ ...text, ...file })).toEqual(['application/json', 'words']);
  const { blob, ...rest } = openAsset({ ...text, ...file });
  expect(blob).toBeInstanceOf(Blob);
  expect(rest).toEqual(text);
});
