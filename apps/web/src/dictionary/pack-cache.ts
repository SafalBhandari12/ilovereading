import { PackMissingError } from './pack-reader.ts';

/** Undefined where the page is not on a secure address. Nothing can be saved there. */
const storage = () => ('caches' in globalThis ? globalThis.caches : undefined);

export const canSavePacks = () => storage() !== undefined;

/**
 * All saved copies of a file: first the one in the pack of its own, then those among the files that make the
 * whole app work offline. They are read from here and not through the offline worker, because after a hard
 * reload no worker stands between the page and the server.
 */
export async function savedCopies(cacheName: string, url: string): Promise<Response[]> {
  const all = storage();
  if (!all) return [];
  const names = [cacheName, ...(await all.keys()).filter((name) => name !== cacheName)];
  const copies = await Promise.all(names.map((name) => all.match(url, { cacheName: name })));
  return copies.filter((copy) => copy !== undefined);
}

/**
 * Asks the server for a file of a pack that is not saved, for the pack reader. Only when that says
 * nothing about the word, or when the reader has allowed it.
 */
export function packFetcher({ cacheName, isHarmless, mayAsk }: {
  cacheName: string;
  /** Files that every lookup needs, whatever the word. */
  isHarmless: (url: string) => boolean;
  mayAsk: () => Promise<boolean>;
}): typeof fetch {
  return async (input, init) => {
    const url = String(input);
    if (!isHarmless(url) && !await mayAsk()) throw new PackMissingError(url, 'not-saved');
    const response = await fetch(url, init);
    // Only a damaged copy is asked for again. The offline worker replaces its own.
    if (response.ok && await storage()?.match(url, { cacheName })) await (await storage()!.open(cacheName)).put(url, response.clone()).catch(() => undefined);
    return response;
  };
}

export type SavedFile = { url: string; bytes: number; sha256: string };

const parallelDownloads = 6;

function integrityOf(sha256: string) {
  const bytes = sha256.match(/../g)!.map((pair) => parseInt(pair, 16));
  return `sha256-${btoa(String.fromCharCode(...bytes))}`;
}

async function isIntact(response: Response, sha256: string) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', await response.arrayBuffer()));
  return `sha256-${btoa(String.fromCharCode(...digest))}` === integrityOf(sha256);
}

/**
 * Saves all files, or checks the saved ones and replaces what is damaged or missing. `isFresh` asks the
 * server for all of them, whatever is there. Files that arrived stay when it is stopped, so the next time goes on from there. The browser refuses a
 * file with any other content than the pack names.
 */
export async function savePack(cacheName: string, files: readonly SavedFile[], { isFresh = false, signal, onProgress }: {
  isFresh?: boolean;
  signal: AbortSignal;
  onProgress: (doneBytes: number) => void;
}): Promise<{ replaced: number }> {
  const cache = await storage()!.open(cacheName);
  const queue = [...files];
  let done = 0;
  let replaced = 0;
  const lanes = await Promise.allSettled(Array.from({ length: parallelDownloads }, async () => {
    for (let file = queue.shift(); file; file = queue.shift()) {
      signal.throwIfAborted();
      const saved = await cache.match(file.url);
      const isGood = saved !== undefined && await isIntact(saved, file.sha256);
      if (isFresh || !isGood) {
        // The offline worker answers with its own good copies, and leaves an address with a question mark to the server.
        // Otherwise only the damaged file would be asked for.
        const response = await fetch(isFresh ? `${file.url}?again` : file.url, {
          cache: saved || isFresh ? 'reload' : 'default', integrity: integrityOf(file.sha256), credentials: 'same-origin', redirect: 'error', signal,
        });
        if (!response.ok) throw new PackMissingError(file.url, 'not-found');
        // A damaged copy stays until here. Nothing from it is ever shown.
        await cache.put(file.url, response);
        if (saved && !isGood) replaced += 1;
      }
      done += file.bytes;
      onProgress(done);
    }
  }));
  const failure = lanes.find(({ status }) => status === 'rejected');
  if (failure) throw (failure as PromiseRejectedResult).reason;
  return { replaced };
}

/** How many of the files are saved, in the pack and among all files of the app. */
export async function countSaved(cacheName: string, files: readonly { url: string }[]): Promise<{ inPack: number; anywhere: number }> {
  const names = await storage()?.keys() ?? [];
  const base = globalThis.location.origin;
  const wanted = new Set(files.map(({ url }) => new URL(url, base).href));
  const found = new Set<string>();
  let inPack = 0;
  for (const name of names) {
    for (const { url } of await (await storage()!.open(name)).keys()) {
      if (!wanted.has(url)) continue;
      found.add(url);
      if (name === cacheName) inPack += 1;
    }
  }
  return { inPack, anywhere: found.size };
}

export const removePack = async (cacheName: string) => { await storage()?.delete(cacheName); };
