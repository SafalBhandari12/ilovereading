import { useSyncExternalStore } from 'react';
import { requestKeeping } from '../storage/persistence';
import { canInterrupt, countTabs, findBlockers, holdVersion, reloadWhenIdle } from './open-tabs';
import { thisVersion, totalSize } from './this-version';
import { ask, findRegistration, isSupported, startWorker } from './worker-client';
import type { SaveReply } from './worker-client';

export type OfflineState = 'unsupported' | 'needed' | 'saving' | 'ready' | 'damaged' | 'update';
/** `connection` goes on by itself when the browser is online again. `server` waits for the reader. */
export type OfflineProblem = 'connection' | 'server' | 'space';
/** What a restart would interrupt. */
export type Blocker = 'import' | 'backup' | 'text' | 'writing' | 'temporary';

export type UpdateStatus = {
  phase: 'none' | 'looking' | 'newest' | 'unknown' | 'downloading' | 'failed' | 'ready' | 'restarting' | 'stuck';
  bytes?: number;
  total?: number;
  problem?: OfflineProblem;
  /** Filled after the reader asked for the restart. */
  blockers: readonly Blocker[];
  tabs: number;
};

export type OfflineStatus = {
  /** From a check of every file. `update` means that a complete new version waits for a restart. */
  state: OfflineState;
  /** Saved and checked, or saved so far. */
  bytes?: number;
  total?: number;
  /** The check at the start still runs, so `state` is not known yet. */
  isChecking: boolean;
  isPaused: boolean;
  isPausing: boolean;
  problem: OfflineProblem | null;
  /** The files of the running version, also while an update waits. */
  isDamaged: boolean;
  /** What the last press of the button did. */
  last: { purpose: 'save' | 'check'; replaced: number };
  update: UpdateStatus;
};

const canSave = thisVersion !== null && isSupported();

let status: OfflineStatus = {
  state: canSave ? 'needed' : 'unsupported', total: totalSize, isChecking: canSave, isPaused: false, isPausing: false, problem: null, isDamaged: false,
  last: { purpose: 'save', replaced: 0 }, update: { phase: 'none', blockers: [], tabs: 1 },
};
const listeners = new Set<() => void>();
let hasStarted = false;

function change(next: Partial<OfflineStatus>) {
  status = { ...status, ...next };
  for (const listener of listeners) listener();
}
const changeUpdate = (next: Partial<UpdateStatus>) => change({ update: { ...status.update, ...next } });

function subscribe(listener: () => void) {
  if (!hasStarted && canSave) {
    hasStarted = true;
    void start();
  }
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

const isUpdateReady = () => ['ready', 'restarting', 'stuck'].includes(status.update.phase);

async function start() {
  const isHeld = holdVersion(thisVersion?.build ?? '').catch(() => undefined);
  window.addEventListener('online', () => {
    if (status.problem === 'connection') void save();
    void lookForUpdate();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && Date.now() - lastLook > lookAgainMs) void lookForUpdate();
  });
  navigator.serviceWorker.addEventListener('message', ({ data }: MessageEvent<UpdateMessage>) => hearUpdate(data));
  navigator.serviceWorker.startMessages();
  const registration = await findRegistration().catch(() => undefined);
  if (!registration?.active) {
    change({ isChecking: false });
    return;
  }
  watchUpdates(registration);
  await isHeld;
  await checkFiles(registration.active);
  void followUpdate();
  void lookForUpdate();
}

async function checkFiles(worker: ServiceWorker) {
  const reply = await ask(worker, 'check', { build: thisVersion?.build });
  if (reply.state === 'failed') {
    change({ state: 'damaged', isDamaged: true, isChecking: false });
    return;
  }
  const { state, doneBytes, totalBytes } = reply;
  change({
    state: state === 'ready' ? (isUpdateReady() ? 'update' : 'ready') : state === 'damaged' ? (isUpdateReady() ? 'update' : 'damaged') : 'needed',
    isDamaged: state === 'damaged', isPaused: state === 'started', isChecking: false, bytes: doneBytes, total: totalBytes,
  });
}

// Saving

let isPauseWanted = false;

/** Saves in slices, because browsers stop a worker that is busy for minutes. */
async function saveAll(): Promise<SaveReply> {
  const registration = await startWorker();
  watchUpdates(registration);
  let replaced = 0;
  for (let hasRetried = false; ;) {
    const worker = registration.active;
    if (!worker) return { state: 'failed', reason: 'connection' };
    const reply = await ask(worker, 'save', { build: thisVersion?.build, onProgress: (bytes) => change({ bytes }) });
    if ('replaced' in reply) replaced += reply.replaced;
    if (reply.state === 'more' && !isPauseWanted) continue;
    if (reply.state !== 'failed') return { ...reply, state: reply.state === 'more' ? 'paused' : reply.state, replaced } as SaveReply;
    if (reply.reason === 'space' || hasRetried || !navigator.onLine) return reply;
    // The server may only have a newer version, whose worker knows other files.
    hasRetried = true;
    await registration.update().catch(() => undefined);
    const next = registration.installing;
    if (next) await new Promise<void>((resolve) => { next.addEventListener('statechange', () => { if (next.state !== 'installing') resolve(); }); });
    if (registration.active === worker) return reply;
  }
}

/** Saves what is missing, and checks and repairs what is there. */
export async function save(): Promise<void> {
  if (!canSave || status.state === 'saving' || status.isChecking) return;
  const purpose = status.state === 'ready' || status.state === 'update' ? 'check' : 'save';
  isPauseWanted = false;
  change({ state: 'saving', isPaused: false, isPausing: false, problem: null, last: { purpose, replaced: 0 }, bytes: 0 });
  try {
    if (purpose === 'save') void requestKeeping();
    const { quota, usage = 0 } = await navigator.storage.estimate();
    if (quota !== undefined && purpose === 'save' && !status.isDamaged && quota - usage < totalSize) {
      change({ state: 'needed', problem: 'space' });
      return;
    }
    const reply = await saveAll();
    if (reply.state === 'ready') {
      change({ state: isUpdateReady() ? 'update' : 'ready', isDamaged: false, last: { purpose, replaced: reply.replaced }, bytes: reply.totalBytes });
      return;
    }
    await afterStop(reply.state === 'failed' ? (reply.reason === 'space' ? 'space' : navigator.onLine ? 'server' : 'connection') : null);
  } catch {
    await afterStop(navigator.onLine ? 'server' : 'connection');
  } finally {
    void followUpdate();
  }
}

/** Says what is really saved after saving ended early. */
async function afterStop(problem: OfflineProblem | null) {
  const worker = (await findRegistration().catch(() => undefined))?.active;
  if (worker) await checkFiles(worker);
  else change({ state: 'needed' });
  change({ problem, isPausing: false });
}

export async function pauseSaving() {
  isPauseWanted = true;
  change({ isPausing: true });
  const worker = (await findRegistration())?.active;
  if (worker) await ask(worker, 'pause');
}

// Updates

type UpdateMessage = { type: 'offline:update' } & ({ phase: 'downloading'; doneBytes: number; totalBytes: number } | { phase: 'started' });

const lookAgainMs = 60 * 60_000;
const retryMs = 60_000;
const maxRetries = 10;
/** One tab at a time saves an update. The next one takes over when that tab is closed. */
const updateLock = 'reader-update';
let lastLook = 0;
let retries = 0;
let watched: ServiceWorkerRegistration | undefined;

function hearUpdate(message: UpdateMessage) {
  if (message?.type !== 'offline:update') return;
  if (message.phase === 'started') void followRestart();
  else if (!isUpdateReady()) changeUpdate({ phase: 'downloading', bytes: message.doneBytes, total: message.totalBytes });
}

function watchUpdates(registration: ServiceWorkerRegistration) {
  if (watched === registration) return;
  watched = registration;
  const follow = () => {
    const worker = registration.installing;
    worker?.addEventListener('statechange', () => { if (worker.state === 'installed') void followUpdate(); });
  };
  registration.addEventListener('updatefound', follow);
  follow();
}

type Update = { worker: ServiceWorker; isSaved: boolean };

/**
 * The newest version, if it is another one than this page. Its worker waits, or has begun to work
 * after all tabs were closed and still answers with the files of this version.
 */
async function findUpdate(): Promise<Update | undefined> {
  for (const worker of [watched?.waiting, watched?.active]) {
    if (!worker) continue;
    const version = await ask(worker, 'version');
    // The server can also go back to this version. Then the one in between is no update.
    if (version.state === 'known') return version.build === thisVersion?.build ? undefined : { worker, isSaved: version.isSaved };
  }
  return undefined;
}

/** Saves a new version beside this one. It does nothing for a reader who has not saved the app. */
async function followUpdate(): Promise<void> {
  if (status.isChecking || status.state === 'needed' || status.state === 'saving' || status.update.phase === 'restarting') return;
  await navigator.locks.request(updateLock, async () => {
    let update = await findUpdate();
    while (update && !update.isSaved) {
      if (status.update.phase !== 'downloading') changeUpdate({ phase: 'downloading', bytes: 0, total: 0 });
      const reply = await ask(update.worker, 'save');
      if (reply.state === 'failed') {
        failUpdate(reply.reason);
        return;
      }
      if (reply.state === 'paused') return;
      update = await findUpdate();
    }
    if (update) changeUpdate({ phase: 'ready', tabs: await countTabs() });
    else if (status.update.phase !== 'newest') changeUpdate({ phase: 'none' });
    if (status.state !== 'needed' && status.state !== 'saving') change({ state: update ? 'update' : status.isDamaged ? 'damaged' : 'ready' });
  });
}

/** The files that arrived are kept, so another try goes on where this one stopped. */
function failUpdate(problem: 'connection' | 'space') {
  changeUpdate({ phase: 'failed', problem });
  if (retries >= maxRetries) return;
  retries += 1;
  window.setTimeout(() => { if (navigator.onLine) void lookForUpdate(); }, retryMs);
}

/** Asks the server for a new version. */
export async function lookForUpdate(isAsked = false): Promise<void> {
  const registration = watched;
  if (!registration) return;
  lastLook = Date.now();
  if (isAsked && !isUpdateReady()) changeUpdate({ phase: 'looking' });
  try {
    await registration.update();
  } catch {
    if (isAsked && !isUpdateReady()) changeUpdate({ phase: 'unknown' });
    return;
  }
  // One that was found now is followed as soon as it is installed.
  if (registration.installing) return;
  if (isAsked && status.update.phase === 'looking' && !await findUpdate()) changeUpdate({ phase: 'newest' });
  await followUpdate();
}

let isReloadWanted = false;

/** Another version answers from now on, because the reader asked for it here or in another tab. */
async function followRestart() {
  const worker = watched?.active;
  const version = worker && await ask(worker, 'version');
  if (version?.state !== 'known' || !version.isStarted || version.build === thisVersion?.build) return;
  if (isReloadWanted) window.location.reload();
  else await reloadWhenIdle();
}

const startTimeoutMs = 15_000;

/** Starts the new version in all tabs, or says what has to finish first. */
export async function restart(isAnyway = false): Promise<void> {
  const blockers = await findBlockers();
  const tabs = await countTabs();
  changeUpdate({ blockers, tabs });
  if (blockers.length > 0 && !(isAnyway && canInterrupt(blockers))) return;
  const update = await findUpdate();
  if (!update?.isSaved) {
    changeUpdate({ phase: 'stuck' });
    return;
  }
  changeUpdate({ phase: 'restarting', blockers: [] });
  window.setTimeout(() => changeUpdate({ phase: 'stuck' }), startTimeoutMs);
  isReloadWanted = isAnyway;
  await ask(update.worker, 'start');
}

export type OfflineActions = {
  save: () => Promise<void>;
  pause: () => Promise<void>;
  lookForUpdate: () => Promise<void>;
  /** `isAnyway` also interrupts what goes on by itself after the restart. */
  restart: (isAnyway?: boolean) => Promise<void>;
};

const actions: OfflineActions = { save, pause: pauseSaving, lookForUpdate: () => lookForUpdate(true), restart };

/** Whether the app works without a connection, and what can be done about it. The same for every part that asks. */
export function useOfflineStatus(): OfflineStatus & OfflineActions {
  return { ...useSyncExternalStore(subscribe, () => status), ...actions };
}

export { canInterrupt };
