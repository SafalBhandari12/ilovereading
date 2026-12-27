import { displayName } from '../file-name';
import type { Recovery } from '../storage/recover';
import { texts } from './texts';

/** What became of files whose copy was interrupted when a tab was closed. */
export function RecoveryNotice({ recovery, onDismiss }: { recovery: Recovery; onDismiss: () => void }) {
  if (recovery.discarded.length + recovery.finished.length === 0) return null;
  return (
    <div className="storage-notice" role="status">
      {recovery.discarded.map((name, index) => <p key={`d${index}`}>{texts.discarded(displayName(name))}</p>)}
      {recovery.finished.map((name, index) => <p key={`f${index}`}>{texts.finished(displayName(name))}</p>)}
      <button type="button" onClick={onDismiss}>{texts.dismiss}</button>
    </div>
  );
}
