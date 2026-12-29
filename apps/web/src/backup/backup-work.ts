import { useSyncExternalStore } from 'react';
import { BackupError, toBackupError } from '../storage/backup-error';
import type { BackupProblem } from '../storage/backup-error';
import type { ExportProgress } from '../storage/backup-export';
import type { ConflictChoice } from '../storage/backup-merge';
import { rememberBackup } from '../storage/backup-history';
import { openBackup, writeBackup } from '../storage/backup-jobs';
import type { OpenedBackup } from '../storage/backup-jobs';
import type { CheckProgress } from '../storage/backup-check';
import type { Preview, RestoreMode, RestoreProgress, RestoreResult } from '../storage/backup-restore';

export type BackupState =
  | { step: 'idle' }
  | { step: 'choosing' }
  | { step: 'running'; progress: ExportProgress | null; isStopping: boolean }
  | { step: 'done'; size: number; books: number; missing: number; isConfirmed: boolean; isRemembered: boolean }
  | { step: 'failed'; problem: BackupProblem };

type Choice = { mode: RestoreMode; conflicts: ConflictChoice };
export type RestoreState =
  | { step: 'idle' }
  | { step: 'checking'; progress: CheckProgress | null; isStopping: boolean }
  /** `hasChanged` when the library changed after a preview was shown, so nothing was done with it. `choice` is what is chosen at first. */
  | { step: 'ready'; preview: Preview; hasChanged: boolean; choice: Choice }
  | { step: 'running'; progress: RestoreProgress | null; isStopping: boolean }
  | { step: 'done'; mode: RestoreMode; result: RestoreResult }
  | { step: 'failed'; during: 'check' | 'restore'; problem: BackupProblem };

type Work = { backup: BackupState; restore: RestoreState };

// Work outlives the page that shows it, so switching views does not cancel anything.
let work: Work = { backup: { step: 'idle' }, restore: { step: 'idle' } };
const listeners = new Set<() => void>();
const stop: { backup?: AbortController; restore?: AbortController } = {};
let opened: OpenedBackup | undefined;

const isRunning = () => ['choosing', 'running'].includes(work.backup.step) || ['checking', 'running'].includes(work.restore.step);

function warn(event: BeforeUnloadEvent) { event.preventDefault(); }

function update(change: Partial<Work>) {
  work = { ...work, ...change };
  if (isRunning()) window.addEventListener('beforeunload', warn);
  else window.removeEventListener('beforeunload', warn);
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
export const useBackupWork = () => useSyncExternalStore(subscribe, () => work);

type SavePicker = (options: { suggestedName: string; types: { description: string; accept: Record<string, string[]> }[] }) => Promise<FileSystemFileHandle>;
const savePicker = () => (window as { showSaveFilePicker?: SavePicker }).showSaveFilePicker;
/** Without it, nobody tells the app whether a download was saved. */
export const canConfirmSaving = () => savePicker() !== undefined;

function fileName(date: Date) {
  const day = [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part) => String(part).padStart(2, '0')).join('-');
  return `library-backup-${day}.zip`;
}

/** Long enough for the browser to have taken over the download. */
const downloadMs = 10 * 60_000;

function download(file: Blob, name: string) {
  const url = URL.createObjectURL(file);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), downloadMs);
}

/** Has to be called by a click, because the browser asks for the place of the file. */
export async function startBackup(hasPages: boolean) {
  if (isRunning()) return;
  const name = fileName(new Date());
  let handle: FileSystemFileHandle | null = null;
  const pick = savePicker();
  if (pick) {
    update({ backup: { step: 'choosing' } });
    try {
      handle = await pick({ suggestedName: name, types: [{ description: 'ZIP', accept: { 'application/zip': ['.zip'] } }] });
    } catch (error) {
      const { problem } = toBackupError(error);
      update({ backup: problem === 'cancelled' ? { step: 'idle' } : { step: 'failed', problem } });
      return;
    }
  }
  const controller = new AbortController();
  stop.backup = controller;
  update({ backup: { step: 'running', progress: null, isStopping: false } });
  try {
    const { size, books, missingOriginals, download: file } = await writeBackup(handle, hasPages, {
      signal: controller.signal,
      onProgress: (progress) => { if (work.backup.step === 'running') update({ backup: { ...work.backup, progress } }); },
    });
    if (file) download(file, name);
    const isConfirmed = handle !== null;
    const isRemembered = await rememberBackup({ kind: 'full', status: isConfirmed ? 'saved' : 'started', size }).then(() => true, () => false);
    update({ backup: { step: 'done', size, books, missing: missingOriginals.length, isConfirmed, isRemembered } });
  } catch (error) {
    update({ backup: { step: 'failed', problem: toBackupError(error).problem } });
  }
}

export function stopBackup() {
  if (work.backup.step === 'running') update({ backup: { ...work.backup, isStopping: true } });
  stop.backup?.abort();
}

/** Reads and checks a backup. Nothing is written. */
export async function checkFile(file: File) {
  if (isRunning()) return;
  closeRestore();
  const controller = new AbortController();
  stop.restore = controller;
  update({ restore: { step: 'checking', progress: null, isStopping: false } });
  try {
    opened = await openBackup(file, {
      signal: controller.signal,
      onProgress: (progress) => { if (work.restore.step === 'checking') update({ restore: { ...work.restore, progress } }); },
    });
    update({ restore: { step: 'ready', preview: opened.preview, hasChanged: false, choice: { mode: 'merge', conflicts: 'newest' } } });
  } catch (error) {
    update({ restore: { step: 'failed', during: 'check', problem: toBackupError(error).problem } });
  }
}

/**
 * Compares the file with the library as it is now, because the preview can be old. For an addition it says
 * when there are conflicts that the reader has not seen. Null when that did not work.
 */
export async function lookAgain(mode: RestoreMode) {
  if (isRunning() || !opened || work.restore.step !== 'ready') return null;
  const { choice, preview: { differences } } = work.restore;
  try {
    const preview = await opened.look();
    const now = { step: 'ready' as const, preview, choice, hasChanged: mode === 'merge' && preview.differences.some((name) => !differences.includes(name)) };
    update({ restore: now });
    return now;
  } catch (error) {
    closeRestore();
    update({ restore: { step: 'failed', during: 'restore', problem: toBackupError(error).problem } });
    return null;
  }
}

/** Restores what this preview showed. When the library is another one by then, nothing is written and the preview comes back. */
export async function startRestore(choice: Choice, { here, differences }: Preview) {
  if (isRunning() || !opened) return;
  const controller = new AbortController();
  stop.restore = controller;
  update({ restore: { step: 'running', progress: null, isStopping: false } });
  try {
    const result = await opened.restore({ ...choice, seen: { library: here.mark, differences } }, {
      signal: controller.signal,
      onProgress: (progress) => { if (work.restore.step === 'running') update({ restore: { ...work.restore, progress } }); },
    });
    update({ restore: { step: 'done', mode: choice.mode, result } });
  } catch (error) {
    const problem = error instanceof BackupError ? error.problem : 'failed';
    const preview = problem === 'changed' ? await opened.look().catch(() => null) : null;
    if (preview) {
      update({ restore: { step: 'ready', preview, hasChanged: true, choice } });
      return;
    }
    update({ restore: { step: 'failed', during: 'restore', problem } });
  }
  opened.close();
  opened = undefined;
}

export function stopRestore() {
  const { restore } = work;
  if (restore.step === 'checking' || restore.step === 'running') update({ restore: { ...restore, isStopping: true } });
  stop.restore?.abort();
}

/** Forgets the chosen file. */
export function closeRestore() {
  opened?.close();
  opened = undefined;
  update({ restore: { step: 'idle' } });
}
