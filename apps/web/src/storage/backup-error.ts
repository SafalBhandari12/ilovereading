export type BackupProblem =
  /** The chosen file is no backup of this app. */
  | 'not-a-backup'
  /** Bytes are missing or differ from what the backup says about them. */
  | 'damaged'
  /** Something in it that no backup of this app has, such as a path that leads out of the archive. */
  | 'unsafe'
  | 'newer'
  | 'too-large'
  | 'space'
  | 'cancelled'
  /** The file on the device could not be read or written. */
  | 'file'
  /** Another backup or restore is running. */
  | 'busy'
  /** The library is no longer what the reader saw when they decided. */
  | 'changed'
  | 'unavailable'
  | 'failed';

export class BackupError extends Error {
  override readonly name = 'BackupError';
  readonly problem: BackupProblem;

  constructor(problem: BackupProblem, options?: ErrorOptions) {
    super(problem, options);
    this.problem = problem;
  }
}

const byName: Partial<Record<string, BackupProblem>> = {
  QuotaExceededError: 'space', AbortError: 'cancelled', NotReadableError: 'file', NotAllowedError: 'file', NoModificationAllowedError: 'file',
};

export function toBackupError(cause: unknown, fallback: BackupProblem = 'failed'): BackupError {
  if (cause instanceof BackupError) return cause;
  const { name, code } = (typeof cause === 'object' && cause !== null ? cause : {}) as { name?: unknown; code?: unknown };
  if (name === 'StorageError') {
    if (code === 'quota') return new BackupError('space', { cause });
    if (code === 'cancelled' || code === 'unavailable') return new BackupError(code, { cause });
  }
  return new BackupError(byName[String(name)] ?? fallback, { cause });
}
