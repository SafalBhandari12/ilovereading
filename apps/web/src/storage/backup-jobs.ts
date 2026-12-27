import { BackupError } from './backup-error';
import type { BackupJob, BackupReply, BackupRequest, JobResults } from './backup-worker';
import type { Preview, RestoreChoice, RestoreProgress, RestoreResult } from './backup-restore';

export type JobOptions<Progress> = { signal: AbortSignal; onProgress: (progress: Progress) => void };

function startWorker() {
  if (!window.isSecureContext) throw new BackupError('unavailable');
  return new Worker(new URL('./backup-worker.ts', import.meta.url), { type: 'module' });
}

function runJob<Job extends BackupJob>(
  worker: Worker, job: Job, { signal, onProgress }: JobOptions<JobResults[Job['type']]['progress']>,
): Promise<JobResults[Job['type']]['done']> {
  if (signal.aborted) return Promise.reject(new BackupError('cancelled'));
  const send = (message: BackupRequest) => worker.postMessage(message);
  // Cancelling asks instead of terminating, so the worker can remove what it wrote.
  const cancel = () => send({ type: 'cancel' });
  return new Promise<JobResults[Job['type']]['done']>((resolve, reject) => {
    worker.onmessage = ({ data }: MessageEvent<BackupReply>) => {
      if (data.type === 'progress') onProgress(data.progress as JobResults[Job['type']]['progress']);
      else if (data.type === 'failed') reject(new BackupError(data.problem));
      else resolve(data.result as JobResults[Job['type']]['done']);
    };
    worker.onerror = (event) => {
      event.preventDefault();
      reject(new BackupError('failed', { cause: event.message }));
    };
    signal.addEventListener('abort', cancel, { once: true });
    send(job);
  }).finally(() => signal.removeEventListener('abort', cancel));
}

/** Writes the library into the chosen file, or collects it for a download when there is none. */
export async function writeBackup(
  handle: FileSystemFileHandle | null, hasPages: boolean, options: JobOptions<JobResults['export']['progress']>,
): Promise<JobResults['export']['done']> {
  const worker = startWorker();
  try {
    return await runJob(worker, { type: 'export', handle, hasPages }, options);
  } finally {
    worker.terminate();
  }
}

/** A backup that was read and checked. It keeps a worker until it is closed. */
export type OpenedBackup = {
  preview: Preview;
  /** The same comparison with the library as it is now. */
  look(): Promise<Preview>;
  restore(choice: RestoreChoice, options: JobOptions<RestoreProgress>): Promise<RestoreResult>;
  close(): void;
};

export async function openBackup(file: File, options: JobOptions<JobResults['check']['progress']>): Promise<OpenedBackup> {
  const worker = startWorker();
  try {
    const preview = await runJob(worker, { type: 'check', file }, options);
    return {
      preview,
      look: () => runJob(worker, { type: 'look' }, { signal: new AbortController().signal, onProgress: () => undefined }),
      restore: (choice, restoreOptions) => runJob(worker, { type: 'restore', choice }, restoreOptions),
      close: () => worker.terminate(),
    };
  } catch (error) {
    worker.terminate();
    throw error;
  }
}
