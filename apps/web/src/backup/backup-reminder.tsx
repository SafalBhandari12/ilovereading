import { useEffect, useState } from 'react';
import { postponeReminder, readBackupDue } from '../storage/backup-history';
import type { BackupDue } from '../storage/backup-history';
import { onAnyChange } from '../storage/changes';
import { texts } from './texts';
import './backup.css';

const quietDays = 3;

/** One calm line in the library when the last backup is older than the reader wants. Otherwise nothing. */
export function BackupReminder() {
  const [due, setDue] = useState<BackupDue | null>(null);
  useEffect(() => {
    let isActive = true;
    const read = () => void readBackupDue().then((found) => { if (isActive) setDue(found); }, () => undefined);
    read();
    const stop = onAnyChange(({ kind }) => { if (kind === 'library') read(); });
    return () => {
      isActive = false;
      stop();
    };
  }, []);
  if (!due) return null;
  return (
    <aside className="backup-reminder" aria-label={texts.title}>
      <p><strong>{texts.due(due.days, due.hasBackup)}</strong> {texts.dueWhy}</p>
      <div className="controls">
        <a className="button" href="#settings/backup">{texts.dueLink}</a>
        <button type="button" onClick={() => {
          setDue(null);
          // If it cannot be saved, the line is back at the next visit.
          postponeReminder(quietDays).catch(() => undefined);
        }}>{texts.later}</button>
      </div>
    </aside>
  );
}
