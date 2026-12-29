import { createDictionary } from './lookup.ts';
import { mayLookUpOnline } from './online-lookup.ts';
import { packFetcher, savedCopies } from './pack-cache.ts';
import { manifestSha256 } from './pack-pin.ts';
import { createPackReader } from './pack-reader.ts';

const baseUrl = `${import.meta.env.BASE_URL}dictionary/en/`;

/** Not the prefix of the offline files, which clean up after themselves. */
export const dictionaryCache = `reader-pack-dictionary-en-${manifestSha256.slice(0, 16)}`;

export const dictionaryReader = createPackReader({
  baseUrl,
  manifestSha256,
  savedCopies: (url) => savedCopies(dictionaryCache, url).catch(() => []),
  fetchFile: packFetcher({ cacheName: dictionaryCache, isHarmless: (url) => url === `${baseUrl}manifest.json`, mayAsk: mayLookUpOnline }),
});

export const { lookup, credits } = createDictionary(dictionaryReader);
