import { useCallback, useEffect, useRef, useState } from 'react';
import { announce, onRemoteChange } from './storage/changes';

/** Short, because a page that is reloaded has no time left to write. */
const pauseMs = 150;

/**
 * Keeps what is being written in a form on the device, so that neither a closed tab nor a closed panel
 * loses it. `content` is null while there is nothing worth keeping, and `keep` stores it, or removes the
 * copy when it gets null. Without `keep` nothing is kept. `revision` stands for the stored record: when it
 * changes, the copy is written again, because the tab that saved has removed it. A form with another
 * record needs another `key`. `onLeft` runs when the form goes with text in it.
 */
export function useUnfinished<T>({ content, revision, keep, onLeft }: {
  content: T | null;
  revision: string;
  keep: ((content: T | null) => Promise<void>) | undefined;
  onLeft?: ((isKept: boolean) => void) | undefined;
}) {
  const [state, setState] = useState<'none' | 'kept' | 'failed'>('none');
  const latest = useRef({ content, keep, onLeft });
  latest.current = { content, keep, onLeft };
  const saved = useRef<string | null>(null);
  /** While the text itself is saved, and after that or after it was discarded. */
  const isSettled = useRef(false);
  const queue = useRef(Promise.resolve());
  const key = content && revision + JSON.stringify(content);

  /** One write after the other, so an older text never lands on a newer one. True when the text is kept. */
  const write = useCallback(async (isLast = false) => {
    let isKept = false;
    queue.current = queue.current.then(async () => {
      const next = latest.current;
      const nextKey = next.content && JSON.stringify(next.content);
      if (!next.keep || isSettled.current || (nextKey === saved.current && !(isLast && nextKey))) return;
      try {
        await next.keep(next.content);
        saved.current = nextKey;
        isKept = true;
        setState(next.content ? 'kept' : 'none');
      } catch {
        setState('failed');
      }
    });
    await queue.current;
    return isKept;
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void write(), pauseMs);
    return () => window.clearTimeout(timer);
  }, [key, write]);
  // Not null, so that a copy of a text that is emptied now is still removed.
  useEffect(() => { saved.current &&= 'older'; }, [revision]);
  // Two tabs can write about the same words, and they have one copy. The one that is done must not take it from the other.
  useEffect(() => onRemoteChange(({ kind }) => { if (kind === 'copy-removed') void write(true); }), [write]);

  useEffect(() => {
    const onHide = () => { if (document.visibilityState === 'hidden') void write(true); };
    const onLeave = () => void write(true);
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', onLeave);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', onLeave);
      const { content: left, onLeft: tell } = latest.current;
      const isLeft = left !== null && !isSettled.current;
      // The panel was closed around the form.
      void write(true).then((isKept) => { if (isLeft) tell?.(isKept); });
    };
  }, [write]);

  /** Runs what saves the text itself, and removes the copy after it. When that fails, the copy stays. */
  const settle = useCallback(async (save: () => Promise<unknown> | void) => {
    isSettled.current = true;
    try {
      await save();
    } catch (error) {
      isSettled.current = false;
      void write(true);
      throw error;
    }
    queue.current = queue.current.then(async () => {
      // A copy that stays behind is offered again, which is better than a lost one.
      await latest.current.keep?.(null).catch(() => undefined);
      announce({ kind: 'copy-removed' });
    });
    await queue.current;
  }, [write]);

  /** A copy that was found is stored already. */
  const found = useCallback((content: T) => { saved.current = JSON.stringify(content); }, []);

  return { state, settle, found };
}
