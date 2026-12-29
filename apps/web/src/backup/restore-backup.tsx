import { useEffect, useRef, useState } from 'react';
import { ActionButton } from '../action-button';
import { takeInterruptedRestore } from '../storage/backup-history';
import { formatBytes } from '../storage/format';
import { checkFile, stopRestore, useBackupWork } from './backup-work';
import type { RestoreState } from './backup-work';
import { RestorePreview } from './restore-preview';
import { cancelledText, explainProblem, texts } from './texts';
import { WorkProgress } from './work-progress';

type Running = Extract<RestoreState, { step: 'running' }>;

function runningText({ progress, isStopping }: Running) {
  if (isStopping) return texts.stopping;
  if (progress?.step === 'saving') return texts.publishing;
  return progress?.step === 'text' ? texts.addingText : texts.copying;
}

function statusText(restore: RestoreState) {
  switch (restore.step) {
    case 'checking': return restore.isStopping ? texts.stopping : texts.checking;
    case 'ready': return texts.checkDone;
    case 'running': return runningText(restore);
    case 'done': return restore.mode === 'replace' ? texts.doneReplace(restore.result.books) : texts.doneMerge(restore.result.books, restore.result.annotations);
    case 'failed': return restore.problem === 'cancelled' ? cancelledText[restore.during] : '';
    case 'idle': return '';
  }
}

const bytesNote = (progress: { bytes: number; total: number } | null) => (
  progress && progress.total > 0 ? `${formatBytes(progress.bytes)} of ${formatBytes(progress.total)}` : undefined
);

export function RestoreBackup() {
  const { backup, restore } = useBackupWork();
  const input = useRef<HTMLInputElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const [wasInterrupted, setWasInterrupted] = useState(false);
  const isBusy = restore.step === 'checking' || restore.step === 'running' || backup.step === 'choosing' || backup.step === 'running';

  useEffect(() => {
    let isActive = true;
    takeInterruptedRestore().then((was) => { if (isActive && was) setWasInterrupted(true); }, () => undefined);
    return () => { isActive = false; };
  }, []);

  // The control that had the focus is gone when a step ends.
  const { step } = restore;
  const lastStep = useRef(step);
  useEffect(() => {
    if (lastStep.current !== step && document.activeElement === document.body) heading.current?.focus();
    lastStep.current = step;
  }, [step]);

  return (
    <div className="backup-part" role="group" aria-labelledby="restore-backup">
      <h3 id="restore-backup" ref={heading} tabIndex={-1}>{texts.restoreTitle}</h3>
      {wasInterrupted && step === 'idle' && <p className="backup-note" role="status">{texts.interrupted}</p>}
      {step !== 'ready' && step !== 'running' && (
        <>
          <p>{texts.restoreIntro}</p>
          <div className="controls">
            <ActionButton disabled={isBusy} onClick={() => input.current?.click()}>{texts.choose}</ActionButton>
            <input
              ref={input} type="file" hidden accept=".zip,application/zip" aria-label={texts.choose}
              onChange={({ currentTarget }) => {
                const [file] = currentTarget.files ?? [];
                currentTarget.value = '';
                if (file) void checkFile(file);
              }}
            />
          </div>
        </>
      )}
      <p role="status">{statusText(restore)}</p>
      {restore.step === 'checking' && (
        <WorkProgress
          label={texts.checkProgressLabel} value={restore.progress?.bytes} max={restore.progress?.total ?? 1} note={bytesNote(restore.progress)}
          isStopping={restore.isStopping} onStop={stopRestore}
        />
      )}
      {restore.step === 'ready' && <RestorePreview preview={restore.preview} hasChanged={restore.hasChanged} choice={restore.choice} />}
      {restore.step === 'running' && (
        <WorkProgress
          label={texts.restoreProgressLabel} value={restore.progress?.step === 'saving' ? undefined : restore.progress?.bytes}
          max={restore.progress?.total ?? 1} note={bytesNote(restore.progress)} isStopping={restore.isStopping}
          // The last step cannot be stopped halfway, and it is short.
          onStop={restore.progress?.step === 'saving' ? undefined : stopRestore}
          stopLabel={restore.progress?.step === 'text' ? texts.skipText : texts.cancel}
        />
      )}
      {restore.step === 'done' && (
        <>
          <p>{restore.result.hasTextLeft && `${texts.textLeft} `}{texts.reloadAdvice}</p>
          <button type="button" className="primary" onClick={() => window.location.reload()}>{texts.reload}</button>
        </>
      )}
      {restore.step === 'failed' && restore.problem !== 'cancelled' && <p role="alert">{explainProblem(restore.problem, restore.during)}</p>}
    </div>
  );
}
