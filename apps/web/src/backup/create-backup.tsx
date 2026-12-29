import { useState } from 'react';
import { ActionButton } from '../action-button';
import type { BackupRecord } from '../storage/library-records';
import { canConfirmSaving, startBackup, stopBackup, useBackupWork } from './backup-work';
import type { BackupState } from './backup-work';
import { cancelledText, explainProblem, texts } from './texts';
import { WorkProgress } from './work-progress';

function statusText(backup: BackupState) {
  switch (backup.step) {
    case 'choosing': return texts.choosing;
    case 'running': return backup.isStopping ? texts.stopping : texts.bookOf(backup.progress?.doneBooks ?? 0, backup.progress?.books ?? 0);
    case 'done': return (backup.isConfirmed ? texts.saved : texts.downloadStarted)(backup.books, backup.size);
    case 'failed': return backup.problem === 'cancelled' ? cancelledText.backup : '';
    case 'idle': return '';
  }
}

function lastText(last: BackupRecord | undefined) {
  if (!last) return texts.neverSaved;
  return (last.status === 'saved' ? texts.lastSaved : texts.lastStarted)(last.at, last.size);
}

export function CreateBackup({ last }: { last: BackupRecord | undefined | null }) {
  const { backup, restore } = useBackupWork();
  const [isSmaller, setIsSmaller] = useState(false);
  const isBusy = backup.step === 'choosing' || backup.step === 'running';
  const progress = backup.step === 'running' ? backup.progress : null;
  return (
    <div className="backup-part" role="group" aria-label={texts.save}>
      {last !== null && <p className="backup-last">{lastText(last)}</p>}
      <label className="backup-choice">
        <input type="checkbox" checked={isSmaller} disabled={isBusy} onChange={({ target }) => setIsSmaller(target.checked)} />
        <span>
          {texts.smaller}
          <span className="backup-muted">{texts.smallerHelp}</span>
        </span>
      </label>
      <div className="controls">
        <ActionButton
          className="primary" id="save-backup" disabled={isBusy || restore.step === 'checking' || restore.step === 'running'}
          onClick={() => void startBackup(!isSmaller)}
        >
          {isBusy ? texts.saving : texts.save}
        </ActionButton>
      </div>
      <p role="status">{statusText(backup)}</p>
      {backup.step === 'running' && (
        <WorkProgress
          label={texts.progressLabel} value={progress?.doneBytes} max={progress?.bytes ?? 1} note={texts.keepOpen}
          isStopping={backup.isStopping} onStop={stopBackup}
        />
      )}
      {backup.step === 'done' && backup.missing > 0 && <p className="backup-note" data-tone="warning">{texts.missing(backup.missing)}</p>}
      {backup.step === 'done' && !backup.isRemembered && <p className="backup-note" data-tone="warning">{texts.notRemembered}</p>}
      {backup.step === 'failed' && backup.problem !== 'cancelled' && <p role="alert">{explainProblem(backup.problem, 'backup')}</p>}
      <p className="backup-muted">{texts.notPrivate}{!canConfirmSaving() && ` ${texts.largeDownload}`}</p>
    </div>
  );
}
