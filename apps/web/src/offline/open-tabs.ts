import { backupLock } from '../storage/backup-library';
import { importLock, processingLock } from '../storage/locks';
import type { Blocker } from './offline-status';

const versionLock = 'reader-version-';

/**
 * Tells the offline worker, for as long as this page is open, which version's files it needs.
 * Resolves when that is known, because the worker deletes nothing while a tab has not said it.
 */
export function holdVersion(build: string) {
  return new Promise<void>((resolve, reject) => {
    navigator.locks.request(versionLock + build, { mode: 'shared' }, () => {
      resolve();
      return new Promise<never>(() => undefined);
    }).catch(reject);
  });
}

const heldLocks = async () => (await navigator.locks.query()).held?.map(({ name = '' }) => name) ?? [];

export const countTabs = async () => (await heldLocks()).filter((name) => name.startsWith(versionLock)).length;

/**
 * Something that was typed in this tab and not saved. A reload would lose it. A form with short fields says so
 * itself with `data-unsaved`, because only it knows what is stored. Searches and page numbers are not kept by anybody.
 */
const hasOpenText = () => document.querySelector('[data-unsaved="true"]') !== null
  || [...document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('textarea:not([readonly]), input[type="password"]')].some(({ value }) => value.trim() !== '');

/** A PDF that is read without storing it. The book and its notes end with a reload, see ReaderPanel. */
const hasTemporaryBook = () => 'temporaryBook' in document.documentElement.dataset;

/** What a restart would interrupt, in any tab. The locks go with the tab that holds them, so none is left behind. */
export async function findBlockers(): Promise<Blocker[]> {
  const names = await heldLocks();
  const holds = (start: string) => names.some((name) => name.startsWith(start));
  const found: [Blocker, boolean][] = [
    ['backup', holds(backupLock)],
    // A restore holds the lock of an import for each file it copies.
    ['import', holds(importLock('')) && !holds(backupLock)],
    ['text', holds(processingLock('')) && !holds(backupLock)],
    ['writing', hasOpenText()],
    ['temporary', hasTemporaryBook()],
  ];
  return found.filter(([, isRunning]) => isRunning).map(([blocker]) => blocker);
}

/** These go on after a restart, or the reader can judge them. The others have to finish first. */
export const canInterrupt = (blockers: readonly Blocker[]) => blockers.every((blocker) => ['text', 'writing', 'temporary'].includes(blocker));

const lookAgainMs = 1000;

/** Reloads this page once nothing here is lost by it. Until then the worker keeps the files of its version. */
export async function reloadWhenIdle() {
  while (!canInterrupt(await findBlockers()) || hasOpenText() || hasTemporaryBook()) await new Promise((resolve) => { window.setTimeout(resolve, lookAgainMs); });
  window.location.reload();
}
