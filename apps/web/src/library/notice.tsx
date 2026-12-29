import { useEffect, useSyncExternalStore } from 'react';
import { Icon } from '../shell/icons';
import { explainUnsaved, toStorageError } from '../storage/errors';
import { texts } from './texts';

type Notice = { text: string; tone: 'info' | 'error' };

let notice: Notice | null = null;
const listeners = new Set<() => void>();

function show(next: Notice | null) {
  notice = next;
  for (const listener of listeners) listener();
}

export const say = (text: string) => show({ text, tone: 'info' });
export const sayProblem = (text: string) => show({ text, tone: 'error' });
/** `name` has to be safe to show. */
export const sayFailure = (error: unknown, name: string) => sayProblem(`${texts.saveFailed} ${explainUnsaved(toStorageError(error).code, name)}`);

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

const shownMs = 6000;

/** What the last action did. Problems stay until they are dismissed. */
export function NoticeBar() {
  const current = useSyncExternalStore(subscribe, () => notice);
  useEffect(() => {
    if (current?.tone !== 'info') return;
    const timer = window.setTimeout(() => show(null), shownMs);
    return () => window.clearTimeout(timer);
  }, [current]);
  return (
    <div className="shell-notice" data-tone={current?.tone}>
      <p role="status">{current?.tone === 'info' && current.text}</p>
      {current?.tone === 'error' && <p role="alert">{current.text}</p>}
      {current && (
        <button type="button" aria-label={texts.dismiss} onClick={() => show(null)}><Icon name="close" /></button>
      )}
    </div>
  );
}
