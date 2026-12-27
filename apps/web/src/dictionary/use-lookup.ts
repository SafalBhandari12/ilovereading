import { useCallback, useRef, useState } from 'react';
import { lookup } from './dictionary';
import type { LookupResult } from './lookup';

export type Looked =
  | { phase: 'idle' }
  | { phase: 'looking' }
  | { phase: 'done'; id: number; result: LookupResult }
  /** The browser lacks something that the check of the files needs. */
  | { phase: 'failed' };

/** Looks words up and drops the answer to all but the last one. */
export function useLookup() {
  const [looked, setLooked] = useState<Looked>({ phase: 'idle' });
  const latest = useRef(0);

  const find = useCallback(async (word: string) => {
    const id = latest.current += 1;
    setLooked((before) => (before.phase === 'done' ? before : { phase: 'looking' }));
    try {
      const result = await lookup(word);
      if (id === latest.current) setLooked({ phase: 'done', id, result });
    } catch {
      if (id === latest.current) setLooked({ phase: 'failed' });
    }
  }, []);

  return { looked, find };
}
