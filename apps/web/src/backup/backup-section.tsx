import { useEffect, useRef, useState } from 'react';
import { getBackups, getReminder, reminderDays, setReminder } from '../storage/backup-history';
import type { ReminderDays } from '../storage/backup-history';
import { onAnyChange } from '../storage/changes';
import { formatBytes } from '../storage/format';
import type { BackupRecord } from '../storage/library-records';
import { CreateBackup } from './create-backup';
import { RestoreBackup } from './restore-backup';
import { texts } from './texts';
import './backup.css';

export const backupAddress = '#settings/backup';

/** Everything about backups, for the settings page. */
export default function BackupSection() {
  const [backups, setBackups] = useState<BackupRecord[] | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  // The reminder in the library leads here.
  useEffect(() => { if (window.location.hash === backupAddress) heading.current?.focus(); }, []);
  useEffect(() => {
    let isActive = true;
    const read = () => void getBackups().then((found) => { if (isActive) setBackups(found); }, () => undefined);
    read();
    const stop = onAnyChange(({ kind }) => { if (kind === 'library') read(); });
    return () => {
      isActive = false;
      stop();
    };
  }, []);
  return (
    <section className="backup" id="backup" aria-labelledby="backup-title">
      <h2 id="backup-title" ref={heading} tabIndex={-1}>{texts.title}</h2>
      <p>{texts.intro}</p>
      <CreateBackup last={backups && backups.find(({ kind }) => kind === 'full')} />
      <RestoreBackup />
      <ReminderSetting />
      {backups && backups.length > 0 && <History backups={backups} />}
    </section>
  );
}

function ReminderSetting() {
  const [days, setDays] = useState<ReminderDays>();
  const [hasFailed, setHasFailed] = useState(false);
  useEffect(() => {
    let isActive = true;
    getReminder().then((reminder) => { if (isActive) setDays(reminder.days); }, () => { if (isActive) setDays(30); });
    return () => { isActive = false; };
  }, []);

  async function change(value: string) {
    const next = reminderDays.find((known) => String(known) === value);
    if (next === undefined) return;
    const before = days;
    setDays(next);
    try {
      await setReminder(next);
      setHasFailed(false);
    } catch {
      setDays(before);
      setHasFailed(true);
    }
  }
  return (
    <div className="backup-part">
      <h3>{texts.reminderTitle}</h3>
      <label className="backup-field">
        <span>{texts.reminderLabel}</span>
        <select value={days ?? 30} disabled={days === undefined} onChange={({ target }) => void change(target.value)}>
          {reminderDays.map((value) => <option key={value} value={value}>{texts.reminderChoice(value)}</option>)}
        </select>
      </label>
      <p className="backup-muted">{texts.reminderNote}</p>
      {hasFailed && <p role="alert">{texts.reminderFailed}</p>}
    </div>
  );
}

function History({ backups }: { backups: readonly BackupRecord[] }) {
  return (
    <details className="backup-books backup-part">
      <summary>{texts.historyTitle}</summary>
      <ul>
        {backups.map(({ id, at, kind, status, size }) => (
          <li key={id}>
            <span>{texts.made(at)}</span>
            <span className="backup-muted">
              {[kind === 'full' ? texts.historyFull : texts.historyNotes, size !== null && formatBytes(size), status === 'saved' ? texts.historySaved : texts.historyStarted].filter(Boolean).join(', ')}
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}
