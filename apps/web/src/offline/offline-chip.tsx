import { useOfflineStatus } from './offline-status';
import type { OfflineStatus } from './offline-status';
// Listens for the browser's offer to install the app, which comes before any view is open.
import './install-app';
import { texts } from './texts';
import './offline.css';

function chipText({ state, isChecking, isPaused, bytes = 0, total = 0 }: OfflineStatus) {
  if (isChecking) return texts.chip.checking;
  if (state === 'saving') return texts.chip.saving(Math.floor((bytes / Math.max(1, total)) * 100));
  if (state === 'needed') return isPaused ? texts.chip.paused : texts.chip.needed;
  return state === 'unsupported' ? null : texts.chip[state];
}

const shapes: Record<Exclude<OfflineStatus['state'], 'unsupported'>, string> = {
  needed: 'M12 4v11M7 10.5l5 5 5-5M4 20h16',
  saving: 'M12 4v11M7 10.5l5 5 5-5M4 20h16',
  ready: 'm5 12.5 4.5 4.5L19 7.5',
  damaged: 'M12 4 2.8 19.5h18.4zM12 10v4.5M12 17h.01',
  update: 'M19 12a7 7 0 1 1-2.1-5M19 3.5V8h-4.5',
};

/** A small link for the menu that says whether the app works offline. Leads to the offline settings. */
export function OfflineChip() {
  const offline = useOfflineStatus();
  const text = chipText(offline);
  if (!text || offline.state === 'unsupported') return null;
  return (
    <a className="offline-chip" href="#settings/offline" data-state={offline.isChecking ? undefined : offline.state}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d={shapes[offline.state]} /></svg>
      <span>{text}</span>
    </a>
  );
}
