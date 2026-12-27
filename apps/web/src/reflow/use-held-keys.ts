import { useCallback, useEffect, useLayoutEffect, useReducer, useRef } from 'react';

export type BookKey = { key: string; shiftKey: boolean; isOnStage: boolean };

/** More than anybody presses in time. A key that is held down must not turn pages for minutes. */
const maxHeld = 40;

/**
 * Keys that come before the pages they are meant for: while the book is cut into pages, or while a page goes over.
 * They wait and are done in order, each one on the pages that the one before it led to.
 */
export function useHeldKeys({ isTooEarly, take }: { isTooEarly: (key: BookKey) => boolean; take: (key: BookKey) => void }) {
  const held = useRef<BookKey[]>([]);
  const [turn, wake] = useReducer((count: number) => count + 1, 0);
  const latest = useRef({ isTooEarly, take });
  useLayoutEffect(() => { latest.current = { isTooEarly, take }; });

  useEffect(() => {
    const [next] = held.current;
    if (!next || latest.current.isTooEarly(next)) return;
    held.current.shift();
    latest.current.take(next);
    if (held.current.length > 0) wake();
  }, [turn]);

  /** Returns false when the key can be done now. */
  const hold = (key: BookKey) => {
    if (held.current.length === 0 && !isTooEarly(key)) return false;
    if (held.current.length < maxHeld) held.current.push(key);
    return true;
  };
  /** Returns true when there was something to forget. */
  const forget = useCallback(() => held.current.splice(0).length > 0, []);
  return { hold, wake, forget };
}
