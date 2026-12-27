import { ActionButton } from '../action-button';
import { displayName } from '../file-name';
import { cancelCopy } from './activity';
import type { Activity } from './activity';
import { formatBytes } from './format';

type Copying = NonNullable<Activity['copying']>;

function copyingText({ name, purpose, progress, cancelling }: Copying) {
  const shown = displayName(name);
  if (cancelling) return 'Stopping…';
  if (purpose === 'check') return `Checking ${shown}…`;
  if (progress?.phase === 'checking') return `Checking the copy of ${shown}…`;
  if (progress?.phase === 'comparing') return `This PDF is already stored. Checking the stored copy…`;
  return `Copying ${shown}…`;
}

/** What is happening to a stored file, and how the last step ended. */
export function CopyStatus({ copying, message }: Pick<Activity, 'copying' | 'message'>) {
  return (
    <>
      <p role="status">{copying ? copyingText(copying) : message?.tone === 'info' && message.text}</p>
      {copying && <CopyProgress copying={copying} />}
      {message?.tone === 'error' && !message.bookId && <p role="alert">{message.text}</p>}
    </>
  );
}

function CopyProgress({ copying }: { copying: Copying }) {
  const { progress, purpose, cancelling } = copying;
  return (
    <div className="storage-progress">
      <progress
        aria-label={!progress || progress.phase === 'copying' ? 'Copy progress' : 'Check progress'}
        max={progress?.total ?? 1} value={progress?.bytes}
      />
      <span className="storage-muted">
        {progress ? `${formatBytes(progress.bytes)} of ${formatBytes(progress.total)}` : 'Starting…'}
      </span>
      <ActionButton disabled={cancelling} onClick={cancelCopy}>
        {purpose === 'import' ? 'Cancel import' : 'Cancel check'}
      </ActionButton>
    </div>
  );
}
