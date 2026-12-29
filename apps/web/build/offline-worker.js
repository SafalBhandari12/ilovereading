/* global self, caches, Request, Response, Headers, Blob, AbortController, fetch, URL, crypto, btoa, navigator, setTimeout, clearTimeout, DOMException */
// The build puts the list of its files in front of this. See docs/adr/0004-offline-lab-cache.md.
const { build, appPage, files } = self.__offlineFiles;
const cachePrefix = 'reader-lab-';
const cacheName = cachePrefix + build;
/** Entries that are no files of the app. This one means that the version once was complete. */
const savedMark = '/__saved';
/** When the version began to answer for new pages. A complete update waits for that until the reader wants it. */
const startedMark = '/__started';
const olderList = '/__older';
/** Every open page holds a lock with the version it belongs to. */
const versionLock = 'reader-version-';
const byPath = new Map(files.map((file) => [file.url, file]));
const parallelDownloads = 6;
/** Browsers stop a worker after about five minutes of one task. The page asks again after each slice. */
const sliceMs = 60_000;
const silenceMs = 30_000;
const retryAfterMs = [500, 2000];
const forgetful = 'DataError';

const sizeOf = (list) => list.reduce((sum, { bytes }) => sum + bytes, 0);
const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

async function hashOf(bytes) {
  return btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))));
}
const isIntact = async (response, { hash }) => await hashOf(await response.arrayBuffer()) === hash;

const writeJson = (cache, path, value) => cache.put(path, new Response(JSON.stringify(value)));
const cacheNames = async () => (await caches.keys()).filter((name) => name.startsWith(cachePrefix));

/** Reads without opening, because opening brings back a cache that was deleted a moment ago. */
const savedFile = (name, path) => caches.match(path, { cacheName: name });

/** A version that was saved completely, or undefined. */
async function savedVersion(name) {
  const list = await (await savedFile(name, savedMark))?.json();
  if (!list) return undefined;
  const startedAt = await (await savedFile(name, startedMark))?.json() ?? 0;
  return { name, startedAt, list, files: new Map(list.map((file) => [file.url, file])) };
}

/** Read once for each start of the worker. Saving, starting and deleting forget it. */
const known = new Map();
function knownVersion(name) {
  const version = known.get(name) ?? savedVersion(name).then((found) => {
    if (!found) known.delete(name);
    return found;
  });
  known.set(name, version);
  return version;
}

// Checking and saving

/** The version that a page asks about: its own, when this worker is newer and still answers for it. */
async function askedVersion(asked) {
  const name = cachePrefix + asked;
  const older = asked && name !== cacheName ? await savedVersion(name) : undefined;
  return older ? { name, list: older.list } : { name: cacheName, list: files };
}

/** Hashes every saved file, because a file that is only present can still be damaged. */
async function check({ name, list }, onProgress = () => undefined) {
  const wasSaved = Boolean(await savedVersion(name));
  const totalBytes = sizeOf(list);
  let checked = 0;
  let doneBytes = 0;
  for (const file of list) {
    const stored = await savedFile(name, file.url);
    if (stored && await isIntact(stored, file)) doneBytes += file.bytes;
    checked += file.bytes;
    onProgress(checked);
  }
  const isComplete = doneBytes === totalBytes;
  // Decides who answers a request, and nothing else. What the page says always comes from the hashes above.
  if (isComplete && !wasSaved) {
    await writeJson(await caches.open(name), savedMark, list);
    known.clear();
  }
  return { state: isComplete ? 'ready' : wasSaved ? 'damaged' : doneBytes > 0 ? 'started' : 'empty', doneBytes, totalBytes };
}

/** Reads a response piece by piece, so that progress shows and a silent connection is noticed. */
async function readBody(response, onBytes, stop) {
  const reader = response.body.getReader();
  const parts = [];
  for (;;) {
    const timer = setTimeout(stop, silenceMs);
    const { value, done } = await reader.read().finally(() => clearTimeout(timer));
    if (done) return new Blob(parts).arrayBuffer();
    parts.push(value);
    onBytes(value.byteLength);
  }
}

async function request({ url, hash }, cacheMode, onBytes, signal) {
  const controller = new AbortController();
  const stop = () => controller.abort();
  signal?.addEventListener('abort', stop, { once: true });
  const timer = setTimeout(stop, silenceMs);
  try {
    const response = await fetch(new Request(url, {
      cache: cacheMode, mode: 'same-origin', credentials: 'same-origin', redirect: 'error', signal: controller.signal,
    }));
    clearTimeout(timer);
    if (!response.ok) throw new Error('This file is not on the server.');
    const bytes = await readBody(response, onBytes, stop);
    if (await hashOf(bytes) !== hash) return undefined;
    const headers = new Headers(response.headers);
    // The body is stored unpacked. The other headers, such as the content policy, still apply.
    for (const name of ['content-encoding', 'content-length', 'transfer-encoding']) headers.delete(name);
    return new Response(bytes, { headers });
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', stop);
  }
}

/** Resolves only with exactly this version's file. */
async function download(file, { onBytes = () => undefined, signal } = {}) {
  let received = 0;
  const count = (bytes) => {
    received += bytes;
    onBytes(bytes);
  };
  // The page has loaded some files already. The browser's own copy is as good when its content is right.
  const quick = await request(file, 'default', count, signal);
  if (quick) return quick;
  onBytes(-received);
  const fresh = await request(file, 'reload', onBytes, signal);
  if (!fresh) throw new Error('The server has another version of this file.');
  return fresh;
}

async function downloadPatiently(file, { onBytes, signal }) {
  for (const wait of retryAfterMs) {
    let received = 0;
    try {
      return await download(file, { signal, onBytes: (bytes) => { received += bytes; onBytes(bytes); } });
    } catch (error) {
      onBytes(-received);
      if (signal.aborted) throw error;
      await pause(wait);
    }
  }
  return download(file, { onBytes, signal });
}

/** The same file from another version, if it has not changed since. */
async function unchangedCopy(file, names) {
  for (const name of names) {
    const stored = await savedFile(name, file.url);
    if (stored && await isIntact(stored.clone(), file)) return stored;
  }
  return undefined;
}

/**
 * Saves every file that is missing or damaged, and keeps each one that arrived, whatever happens later.
 * Ends early when it is aborted, when a file cannot be had, or after `sliceMs`.
 */
async function fill({ name, list }, { signal, onProgress }, isRetry = false) {
  const cache = await caches.open(name);
  const others = (await cacheNames()).filter((other) => other !== name);
  const queue = [...list];
  const began = Date.now();
  let doneBytes = 0;
  let replaced = 0;
  let failure;
  const count = (bytes) => {
    doneBytes += bytes;
    onProgress(doneBytes);
  };

  async function store(file) {
    const stored = await cache.match(file.url);
    if (stored && await isIntact(stored, file)) return count(file.bytes);
    const copy = await unchangedCopy(file, others);
    const response = copy ?? await downloadPatiently(file, { onBytes: count, signal });
    await cache.put(file.url, response);
    if (!await cache.match(file.url)) throw new DOMException('The cache keeps nothing.', forgetful);
    if (copy) count(file.bytes);
    if (stored) replaced += 1;
  }

  // Waits for all lanes, so that files on their way are saved before the browser may stop the worker.
  await Promise.all(Array.from({ length: parallelDownloads }, async () => {
    while (queue.length > 0 && !failure && !signal.aborted && Date.now() - began < sliceMs) {
      await store(queue.shift()).catch((error) => { failure ??= error; });
    }
  }));
  if (signal.aborted) return { state: 'paused', replaced };
  // WebKit can lose a whole cache and then accept files for it without keeping them. Only a new one helps.
  if (failure?.name === forgetful && !isRetry) {
    await caches.delete(name);
    known.clear();
    return fill({ name, list }, { signal, onProgress }, true);
  }
  if (failure) return { state: 'failed', reason: failure.name === 'QuotaExceededError' ? 'space' : 'connection', replaced };
  return { state: queue.length > 0 ? 'more' : 'complete', replaced };
}

// Versions

/** Which version each open page belongs to. */
async function openVersions() {
  const { held = [] } = await navigator.locks.query();
  return new Map(held.filter(({ name }) => name.startsWith(versionLock)).map(({ clientId, name }) => [clientId, cachePrefix + name.slice(versionLock.length)]));
}

let older;
/** Versions from before this one took over, which open pages may still need. */
const olderNames = () => (older ??= (async () => await (await savedFile(cacheName, olderList))?.json() ?? [])());

/** The older version that answers while this one is not complete or was not started yet. */
async function versionBefore() {
  const found = (await Promise.all((await olderNames()).map(knownVersion))).filter(Boolean);
  return found.sort((a, b) => b.startedAt - a.startedAt)[0];
}

async function markStarted() {
  if ((await knownVersion(cacheName))?.startedAt) return;
  await writeJson(await caches.open(cacheName), startedMark, Date.now());
  known.clear();
}

/**
 * The version for a page that opens now. A complete update starts here when nobody uses the version
 * before it any more. Undefined when nothing complete is saved.
 */
async function versionToOpen() {
  const own = await knownVersion(cacheName);
  if (own?.startedAt) return own;
  const before = await versionBefore();
  if (own && (!before || (await openVersions()).size === 0)) {
    await markStarted();
    return own;
  }
  return before;
}

/** Deletes what no page needs any more, once this version is complete and in use. */
async function dropOlder() {
  const names = await olderNames();
  if (names.length === 0 || !(await savedVersion(cacheName))?.startedAt) return;
  const open = await openVersions();
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
  // A page that has not said yet which version it belongs to may need any of them.
  if (windows.filter(({ url }) => /^\/app(\/|$)/.test(new URL(url).pathname)).length > open.size) return;
  const inUse = new Set(open.values());
  const left = names.filter((name) => inUse.has(name));
  await Promise.all(names.filter((name) => !inUse.has(name)).map((name) => caches.delete(name)));
  await writeJson(await caches.open(cacheName), olderList, left);
  older = undefined;
  known.clear();
}

async function tellPages(message) {
  for (const client of await self.clients.matchAll({ type: 'window', includeUncontrolled: true })) client.postMessage({ type: 'offline:update', ...message });
}

/**
 * Installing downloads nothing and never fails. The pages ask the new worker for its files afterwards,
 * piece by piece. WebKit forgets what a worker saved when its installation fails, and Chromium
 * stops an installation after five minutes.
 */
self.addEventListener('install', (event) => event.waitUntil((async () => {
  const saved = await Promise.all((await cacheNames()).map(savedVersion));
  // Nobody is served from an older set, so there is nothing to wait for.
  if (!saved.some(Boolean)) await self.skipWaiting();
})()));

// Happens when the last page of the version before is closed, or when the reader asks for the restart.
self.addEventListener('activate', (event) => event.waitUntil((async () => {
  const others = (await cacheNames()).filter((name) => name !== cacheName);
  if (others.length > 0) await writeJson(await caches.open(cacheName), olderList, others);
  older = undefined;
  // One that is not complete yet goes on serving the version before.
  if (await savedVersion(cacheName)) await markStarted();
  await dropOlder();
  await self.clients.claim();
  await tellPages({ phase: 'started' });
})()));

// Requests of the page

let saving;
const tellMs = 250;

const operations = {
  async check(onProgress, asked) {
    await dropOlder();
    return check(await askedVersion(asked), onProgress);
  },
  async save(onProgress, asked) {
    saving = new AbortController();
    const version = await askedVersion(asked);
    const isUpdate = !asked;
    let lastTold = 0;
    const result = await fill(version, {
      signal: saving.signal,
      onProgress(doneBytes) {
        onProgress(doneBytes);
        if (!isUpdate || Date.now() - lastTold < tellMs) return;
        lastTold = Date.now();
        void tellPages({ phase: 'downloading', doneBytes, totalBytes: sizeOf(version.list) });
      },
    });
    if (result.state !== 'complete') return result;
    // Reading everything back also covers a write that the browser lost.
    const checked = await check(version);
    if (!await versionBefore()) await markStarted();
    await dropOlder();
    return { ...result, ...checked, state: checked.state === 'ready' ? 'ready' : 'failed', reason: 'connection' };
  },
  async pause() {
    saving?.abort();
    return { state: 'paused' };
  },
  async version() {
    const own = await savedVersion(cacheName);
    return { state: 'known', build, isSaved: Boolean(own), isStarted: Boolean(own?.startedAt) };
  },
  async start() {
    if (!await savedVersion(cacheName)) return { state: 'failed', reason: 'connection' };
    await markStarted();
    await self.skipWaiting();
    // A worker that waited until now says so itself, once it answers for the pages.
    if (!self.registration.waiting) await tellPages({ phase: 'started' });
    return { state: 'started' };
  },
};

self.addEventListener('message', (event) => {
  const [reply] = event.ports;
  const { type = '', build: asked } = event.data ?? {};
  const operation = Object.hasOwn(operations, type.slice(8)) && type.startsWith('offline:') ? operations[type.slice(8)] : undefined;
  if (!reply || !operation) return;
  event.waitUntil(operation((doneBytes) => reply.postMessage({ doneBytes }), asked).catch((error) => (
    { state: 'failed', reason: error?.name === 'QuotaExceededError' ? 'space' : 'connection' }
  )).then((result) => reply.postMessage(result)));
});

/** Never answers with a damaged copy or a file of another version. The file is downloaded instead, or the request fails. */
async function serve({ name, files: own }, path) {
  const file = own.get(path);
  const stored = await savedFile(name, path);
  if (stored && await isIntact(stored.clone(), file)) return stored;
  // A damaged copy stays until there is a good one. Its hash keeps it from ever being used.
  const response = await download(file);
  // The page gets its file even when there is no room to keep it.
  if (await caches.has(name)) await caches.open(name).then((cache) => cache.put(path, response.clone())).catch(() => undefined);
  return response;
}

/** The version that a request of an open page belongs to. Undefined when no saved version has the file. */
async function versionFor(clientId, path) {
  const own = await knownVersion(cacheName);
  const names = await olderNames();
  if (names.length > 0) {
    const mine = (await openVersions()).get(clientId);
    const isOwn = own?.startedAt && byPath.has(path);
    // Pages opened before an update keep their files. Files with a hash in their name are known by it.
    for (const name of isOwn && mine === cacheName ? [] : names) {
      const version = name === mine || !isOwn ? await knownVersion(name) : undefined;
      if (version?.files.has(path)) return version;
    }
  }
  return byPath.has(path) ? own : undefined;
}

/** The page file for the address of a navigation. Undefined for addresses that the site does not have. */
function pageOf(path, paths, app) {
  if (path === '/app' || (path.startsWith('/app/') && !/\.[^/]*$/.test(path))) return app;
  const short = path.length > 1 ? path.replace(/(\/index)?(\.html|\/)$/, '') || '/' : path;
  return [path, short, `${short}/`].find((known) => paths.has(known));
}

async function answerPage(request, path) {
  const version = await versionToOpen();
  // An older version can have the app at another address.
  const page = version && pageOf(path, version.files, version.files.has('/app') ? '/app' : '/');
  // Nothing complete is saved, so the app runs from the network like any other site.
  if (!page) return fetch(request);
  // Without its own page a version cannot start, so the server's may start instead.
  return serve(version, page).catch(() => fetch(request));
}

async function answerFile({ clientId, request }, path) {
  const version = await versionFor(clientId, path);
  return version ? serve(version, path).catch(() => Response.error()) : fetch(request);
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const { origin, pathname, search } = new URL(request.url);
  if (request.method !== 'GET' || origin !== self.location.origin) return;
  if (request.mode === 'navigate') {
    if (pageOf(pathname, byPath, appPage)) event.respondWith(answerPage(request, pathname));
    return;
  }
  // Files with a hash in their name can belong to a version that is still open.
  if (!search && (byPath.has(pathname) || pathname.startsWith('/assets/'))) event.respondWith(answerFile(event, pathname));
});
