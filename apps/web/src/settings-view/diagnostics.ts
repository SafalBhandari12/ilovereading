import { APP_NAME } from '../app-name';
import { getPackStates } from '../dictionary/packs';
import { thisVersion } from '../offline/this-version';
import { isReadable } from '../storage/book-pages';
import { formatBytes } from '../storage/format';
import { readJournal } from '../storage/journal';
import { libraryVersion } from '../storage/library-db';
import { isKeptByBrowser } from '../storage/persistence';
import { readIndexStates } from '../storage/search-records';

const yes = (value: boolean | undefined) => (value === undefined ? 'unknown' : value ? 'yes' : 'no');
const asks = (query: string) => yes(window.matchMedia(query).matches);

/** Numbers about the library. Names, titles and texts stay out of it on purpose. */
async function libraryFacts(): Promise<string[]> {
  try {
    const { books, imports } = await readJournal();
    const states = await readIndexStates();
    return [
      `Books: ${books.length}, with text: ${books.filter(isReadable).length}, searchable: ${states.filter(({ state }) => state === 'searchable').length}`,
      `Books with a problem: ${books.filter(({ damaged, problem }) => damaged || problem).length}, unfinished imports: ${imports.length}`,
      `Largest book: ${books.length > 0 ? `${formatBytes(Math.max(...books.map(({ size }) => size)))}, ${Math.max(0, ...books.map(({ pageCount }) => pageCount ?? 0))} pages at most` : 'none'}`,
    ];
  } catch (error) {
    return [`Library: could not be read (${error instanceof Error ? error.name : 'unknown'})`];
  }
}

/** Facts that help to find a fault, one on each line. */
export async function writeReport(): Promise<string> {
  const estimate = await navigator.storage?.estimate?.().catch(() => undefined);
  const worker = 'serviceWorker' in navigator ? (navigator.serviceWorker.controller ? 'in charge' : 'not in charge') : 'not supported';
  const packs = Object.entries(getPackStates()).map(([id, { state }]) => `${id} ${state}`).join(', ');
  return [
    `${APP_NAME}, version ${thisVersion?.build ?? 'development'}, library format ${libraryVersion}`,
    `Browser: ${navigator.userAgent}`,
    `Window: ${window.innerWidth} x ${window.innerHeight} at ${window.devicePixelRatio}, touch points: ${navigator.maxTouchPoints}`,
    `Language: ${navigator.language}, processor threads: ${navigator.hardwareConcurrency}`,
    `Secure address: ${yes(window.isSecureContext)}, connection: ${navigator.onLine ? 'online' : 'offline'}, offline worker: ${worker}`,
    `Private files: ${yes('storage' in navigator && 'getDirectory' in navigator.storage)}, locks: ${yes('locks' in navigator)}, WebAssembly: ${yes('WebAssembly' in window)}`,
    `Storage: ${estimate?.usage !== undefined ? formatBytes(estimate.usage) : 'unknown'} of ${estimate?.quota !== undefined ? formatBytes(estimate.quota) : 'unknown'}, kept by the browser: ${yes(await isKeptByBrowser())}`,
    ...await libraryFacts(),
    `Packs: ${packs}`,
    `Theme: ${document.documentElement.dataset.theme ?? 'none'}, less motion: ${asks('(prefers-reduced-motion: reduce)')}, more contrast: ${asks('(prefers-contrast: more)')}, system colours: ${asks('(forced-colors: active)')}`,
  ].join('\n');
}
