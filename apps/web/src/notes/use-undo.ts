import { useCallback, useEffect, useRef, useState } from 'react';

const waitMs = 8000;

/** One message about the last deletion, with a way back for a few seconds. The clock stands still while it is pointed at or has the focus. */
export function useUndo() {
  const [offer, setOffer] = useState<{ text: string; undo: (() => Promise<void>) | null } | null>(null);
  const timer = useRef<number | undefined>(undefined);

  const pause = useCallback(() => window.clearTimeout(timer.current), []);
  const resume = useCallback(() => {
    pause();
    timer.current = window.setTimeout(() => setOffer(null), waitMs);
  }, [pause]);
  const show = useCallback((text: string, undo: (() => Promise<void>) | null = null) => {
    setOffer({ text, undo });
    resume();
  }, [resume]);
  const close = useCallback(() => {
    pause();
    setOffer(null);
  }, [pause]);
  useEffect(() => pause, [pause]);
  return { offer, show, close, pause, resume };
}

export type Undo = ReturnType<typeof useUndo>;
