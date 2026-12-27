import { ActionButton } from '../action-button';
import { displayName } from '../file-name';
import { cancelCheck } from './activity';
import type { Activity } from './activity';
import { formatBytes } from './format';

/** How far the check of a stored file is, and how the last one ended. */
export function CheckStatus({ checking, message }: Pick<Activity, 'checking' | 'message'>) {
  return (
    <>
      <p role="status">
        {checking ? checking.isStopping ? 'Stopping…' : `Checking ${displayName(checking.name)}…` : message?.tone === 'info' && message.text}
      </p>
      {checking && <CheckProgress checking={checking} />}
      {message?.tone === 'error' && !message.bookId && <p role="alert">{message.text}</p>}
    </>
  );
}

function CheckProgress({ checking: { progress, isStopping } }: { checking: NonNullable<Activity['checking']> }) {
  return (
    <div className="storage-progress">
      <progress aria-label="Check progress" max={progress?.total ?? 1} value={progress?.bytes} />
      <span className="storage-muted">
        {progress ? `${formatBytes(progress.bytes)} of ${formatBytes(progress.total)}` : 'Starting…'}
      </span>
      <ActionButton disabled={isStopping} onClick={cancelCheck}>Cancel check</ActionButton>
    </div>
  );
}
