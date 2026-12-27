import { checkBackup } from './backup-check';
import type { CheckedBackup, CheckProgress } from './backup-check';
import { BackupError, toBackupError } from './backup-error';
import type { BackupProblem } from './backup-error';
import { exportLibrary } from './backup-export';
import type { ExportProgress, ExportResult } from './backup-export';
import { backupLock } from './backup-library';
import { previewRestore, restoreBackup } from './backup-restore';
import type { Preview, RestoreChoice, RestoreProgress, RestoreResult } from './backup-restore';
import { downloadTarget, fileTarget } from './backup-target';
import { ifFree } from './locks';

export type BackupJob =
  | { type: 'export'; hasPages: boolean; handle: FileSystemFileHandle | null }
  | { type: 'check'; file: File }
  /** Both use the file of the check before them, in the same worker. */
  | { type: 'look' }
  | { type: 'restore'; choice: RestoreChoice };
export type BackupRequest = BackupJob | { type: 'cancel' };

/** What each job reports while it runs, and at its end. */
export type JobResults = {
  export: { progress: ExportProgress; done: ExportResult & { download: Blob | null } };
  check: { progress: CheckProgress; done: Preview };
  look: { progress: never; done: Preview };
  restore: { progress: RestoreProgress; done: RestoreResult };
};
export type BackupReply =
  | { type: 'progress'; progress: unknown }
  | { type: 'done'; result: unknown }
  | { type: 'failed'; problem: BackupProblem };

const progressIntervalMs = 100;
let controller = new AbortController();
let checked: CheckedBackup | undefined;
const reply = (message: BackupReply) => self.postMessage(message);

let lastProgress = 0;
function onProgress(progress: unknown) {
  const now = performance.now();
  if (now - lastProgress < progressIntervalMs) return;
  lastProgress = now;
  reply({ type: 'progress', progress });
}

async function alone<T>(run: () => Promise<T>): Promise<T> {
  let result: { value: T } | undefined;
  if (!await ifFree(backupLock, async () => { result = { value: await run() }; }) || !result) throw new BackupError('busy');
  return result.value;
}

async function run(job: BackupJob, signal: AbortSignal): Promise<unknown> {
  const options = { signal, onProgress };
  switch (job.type) {
    case 'export': return alone(async (): Promise<JobResults['export']['done']> => {
      const settings = { ...options, hasPages: job.hasPages };
      if (job.handle) return { ...await exportLibrary(await fileTarget(job.handle), settings), download: null };
      const target = downloadTarget();
      const result = await exportLibrary(target, settings);
      return { ...result, download: target.result() };
    });
    case 'check':
      checked = await checkBackup(job.file, options);
      return previewRestore(checked);
    case 'look':
      if (!checked) throw new BackupError('failed');
      return previewRestore(checked);
    case 'restore': {
      const backup = checked;
      if (!backup) throw new BackupError('failed');
      return alone(() => restoreBackup(backup, job.choice, options));
    }
  }
}

self.addEventListener('message', ({ data }: MessageEvent<BackupRequest>) => {
  if (data.type === 'cancel') {
    controller.abort();
    return;
  }
  controller = new AbortController();
  void run(data, controller.signal).then(
    (result) => reply({ type: 'done', result }),
    (error: unknown) => reply({ type: 'failed', problem: toBackupError(error).problem }),
  );
});
