import { readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { expect, it, vi } from 'vitest';
import type { PackManifest } from './pack-format.ts';
import { packFetcher } from './pack-cache.ts';

vi.stubEnv('BASE_URL', '/');

const folder = fileURLToPath(new URL('../../public/dictionary/en/', import.meta.url));
const require = createRequire(import.meta.url);

it('states the real size and version of every pack', async () => {
  const { packs } = await import('./packs.ts');
  const manifest = JSON.parse(readFileSync(`${folder}manifest.json`, 'utf8')) as PackManifest;
  const dictionary = [statSync(`${folder}manifest.json`).size, manifest.licence.file.bytes, ...manifest.shards.map(({ bytes }) => bytes)];
  expect(packs[0]).toMatchObject({ version: manifest.version, title: manifest.title, bytes: dictionary.reduce((sum, bytes) => sum + bytes) });
  const recognition = [
    'tesseract.js-core/tesseract-core-lstm.wasm.js', 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js',
    '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz', 'tesseract.js/dist/worker.min.js',
  ].map((file) => statSync(require.resolve(file)).size);
  expect(packs[1]!.bytes).toBe(recognition.reduce((sum, bytes) => sum + bytes));
});

it('asks for nothing that hints at a word without permission', async () => {
  const request = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('file'));
  const options = { cacheName: 'test', isHarmless: (url: string) => url === '/pack/manifest.json' };
  const careful = packFetcher({ ...options, mayAsk: async () => false });
  await expect(careful('/pack/shards/1.bin')).rejects.toMatchObject({ reason: 'not-saved' });
  await expect(careful('/pack/shards/1.bin', { cache: 'reload' })).rejects.toMatchObject({ reason: 'not-saved' });
  expect(request).not.toHaveBeenCalled();
  await careful('/pack/manifest.json');
  await packFetcher({ ...options, mayAsk: async () => true })('/pack/shards/1.bin');
  expect(request.mock.calls.map(([url]) => url)).toEqual(['/pack/manifest.json', '/pack/shards/1.bin']);
  request.mockRestore();
});
