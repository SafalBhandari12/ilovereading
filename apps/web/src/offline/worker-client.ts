/** Talks to the offline worker, see build/offline-worker.js. */
type Sizes = { doneBytes: number; totalBytes: number };
export type CheckReply = Sizes & { state: 'ready' | 'damaged' | 'started' | 'empty' };
export type FailedReply = { state: 'failed'; reason: 'connection' | 'space' };
export type SaveReply = (Sizes & { state: 'ready'; replaced: number }) | { state: 'more' | 'paused'; replaced: number } | FailedReply;
export type VersionReply = { state: 'known'; build: string; isSaved: boolean; isStarted: boolean };

type Replies = { check: CheckReply | FailedReply; save: SaveReply; pause: { state: 'paused' }; version: VersionReply | FailedReply; start: { state: 'started' } | FailedReply };

const workerPath = '/reader-lab-sw.js';
/** Longer than the worker itself waits for a silent connection. */
const silenceMs = 90_000;

export const isSupported = () => window.isSecureContext && 'serviceWorker' in navigator && 'caches' in window && 'locks' in navigator;

export async function findRegistration(): Promise<ServiceWorkerRegistration | undefined> {
  const registration = await navigator.serviceWorker.getRegistration('/');
  const worker = registration?.active ?? registration?.waiting ?? registration?.installing;
  return worker && new URL(worker.scriptURL).pathname === workerPath ? registration : undefined;
}

function activated(worker: ServiceWorker): Promise<void> {
  return new Promise((resolve, reject) => {
    const look = () => {
      if (worker.state === 'activated') resolve();
      else if (worker.state === 'redundant') reject(new Error('The offline worker did not start.'));
      else return;
      worker.removeEventListener('statechange', look);
    };
    worker.addEventListener('statechange', look);
    look();
  });
}

/** Starts the worker if there is none yet. Downloads nothing. */
export async function startWorker(): Promise<ServiceWorkerRegistration> {
  const registration = await navigator.serviceWorker.register(workerPath, { updateViaCache: 'none' });
  const worker = registration.active ?? registration.waiting ?? registration.installing;
  if (!registration.active && worker) await activated(worker);
  return registration;
}

/**
 * Asks one question. `build` names the version it is about, otherwise it is about the worker's own. A worker that stays silent counts as a failure, because
 * browsers stop workers without a word.
 */
export function ask<Operation extends keyof Replies>(
  worker: ServiceWorker, operation: Operation, { build, onProgress }: { build?: string | undefined; onProgress?: (doneBytes: number) => void } = {},
): Promise<Replies[Operation]> {
  return new Promise((resolve) => {
    const { port1, port2 } = new MessageChannel();
    let timer = 0;
    const finish = (reply: Replies[Operation]) => {
      window.clearTimeout(timer);
      port1.close();
      resolve(reply);
    };
    const wait = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => finish({ state: 'failed', reason: 'connection' } as Replies[Operation]), silenceMs);
    };
    port1.onmessage = ({ data }: MessageEvent<Replies[Operation] | Pick<Sizes, 'doneBytes'>>) => {
      if ('state' in data) return finish(data);
      wait();
      onProgress?.(data.doneBytes);
    };
    wait();
    worker.postMessage({ type: `offline:${operation}`, build }, [port2]);
  });
}
