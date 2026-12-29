import { ActionButton } from '../action-button';
import { texts } from './texts';

/** A measured bar with its button to stop. Without a value the browser shows that something goes on. */
export function WorkProgress({ label, value, max, note, isStopping, onStop, stopLabel = texts.cancel }: {
  label: string;
  value: number | undefined;
  max: number;
  note?: string | undefined;
  isStopping: boolean;
  onStop?: (() => void) | undefined;
  stopLabel?: string;
}) {
  return (
    <div className="backup-progress">
      <progress aria-label={label} max={Math.max(1, max)} value={value} />
      {note && <span className="backup-muted">{note}</span>}
      {onStop && <ActionButton disabled={isStopping} onClick={onStop}>{isStopping ? texts.stopping : stopLabel}</ActionButton>}
    </div>
  );
}
