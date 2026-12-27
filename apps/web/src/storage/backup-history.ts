import { announce } from './changes';
import { backupLock, backupSince, restoreMark } from './backup-library';
import { result } from './idb';
import { libraryDatabase, writeLibrary } from './library-db';
import type { StoredBook } from './library-db';
import type { BackupRecord } from './library-records';
import { hasLocks } from './locks';
import { newId } from './logical-id';
import { deletePreference, readPreference, savePreference } from './preferences';

const maxRecords = 50;

export async function getBackups(): Promise<BackupRecord[]> {
  const records = await result<BackupRecord[]>((await libraryDatabase()).transaction('backups').objectStore('backups').getAll());
  return records.sort((a, b) => b.at - a.at);
}

export async function rememberBackup(backup: Omit<BackupRecord, 'id' | 'at'>): Promise<void> {
  await writeLibrary(['backups'], async (transaction) => {
    const store = transaction.objectStore('backups');
    const old = (await result<BackupRecord[]>(store.getAll())).sort((a, b) => b.at - a.at).slice(maxRecords - 1);
    for (const { id } of old) store.delete(id);
    store.put({ id: newId(), at: Date.now(), ...backup } satisfies BackupRecord);
  });
  announce({ kind: 'library' });
}

export const reminderDays = [0, 7, 14, 30, 90] as const;
export type ReminderDays = (typeof reminderDays)[number];
/** `quietUntil` is set when the reader does not want to hear about it now. */
export type Reminder = { days: ReminderDays; quietUntil: number };

const reminderId = 'backup-reminder';
const dayMs = 24 * 60 * 60 * 1000;

export async function getReminder(): Promise<Reminder> {
  const saved = await readPreference(reminderId) as Partial<Reminder> | undefined;
  return {
    days: reminderDays.find((days) => days === saved?.days) ?? 30,
    quietUntil: typeof saved?.quietUntil === 'number' ? saved.quietUntil : 0,
  };
}

export async function setReminder(days: ReminderDays): Promise<void> {
  await savePreference(reminderId, { days, quietUntil: 0 } satisfies Reminder);
  announce({ kind: 'library' });
}

export async function postponeReminder(days: number): Promise<void> {
  const saved = await readPreference(reminderId) as Partial<Reminder> | undefined;
  // The number of days stays unsaved until the reader chooses one.
  await savePreference(reminderId, { ...saved, quietUntil: Date.now() + days * dayMs } satisfies Partial<Reminder>);
}

/** Whole days without a backup, once that is longer than the reader wants. Null when there is nothing to say. */
export function daysWithoutBackup(
  { days, quietUntil }: Reminder, lastBackupAt: number | undefined, firstBookAt: number | undefined, now: number,
): number | null {
  const since = lastBackupAt ?? firstBookAt;
  if (days === 0 || firstBookAt === undefined || since === undefined || now < quietUntil) return null;
  const passed = Math.floor((now - since) / dayMs);
  return passed >= days ? passed : null;
}

export type BackupDue = { days: number; hasBackup: boolean };

/** Whether it is time for a reminder. Exports of notes alone do not count, because they hold no books. */
export async function readBackupDue(): Promise<BackupDue | null> {
  const [reminder, backups, since, database] = await Promise.all([getReminder(), getBackups(), readPreference(backupSince), libraryDatabase()]);
  const last = backups.find(({ kind }) => kind === 'full')?.at;
  const books = await result<StoredBook[]>(database.transaction('books').objectStore('books').getAll());
  const first = books.length > 0 ? Math.max(Math.min(...books.map(({ addedAt }) => addedAt)), typeof since === 'number' ? since : 0) : undefined;
  const days = daysWithoutBackup(reminder, last, first, Date.now());
  return days === null ? null : { days, hasBackup: last !== undefined };
}

/** Whether a restore was cut off since the last call. Its copies are removed when the library opens. */
export async function takeInterruptedRestore(): Promise<boolean> {
  if (!hasLocks() || await readPreference(restoreMark) !== true) return false;
  // Waits for a restore that still runs in another tab, or in one that is just being closed.
  return navigator.locks.request(backupLock, async () => {
    if (await readPreference(restoreMark) !== true) return false;
    await deletePreference(restoreMark);
    return true;
  });
}
