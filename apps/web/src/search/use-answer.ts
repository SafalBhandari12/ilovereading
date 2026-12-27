import { useEffect, useRef, useState } from 'react';

/** Long enough to skip the letters in the middle of a word, and too short to notice. */
const typingPauseMs = 120;

export type Answer<T> = { key: string; value: T } | null;

/**
 * Asks again when `key` changes, after a short pause in typing. The last answer stays until the
 * next one is there, so that the list does not flicker. An empty key asks nothing.
 *
 * A new `version` stands for the same question about something that has changed. It is asked quietly, never
 * before the running search has ended, and an answer that says the same changes nothing on the page.
 */
export function useAnswer<T>(key: string, version: unknown, ask: () => Promise<T | null>) {
  const [answer, setAnswer] = useState<Answer<T>>(null);
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const latestAsk = useRef(ask);
  latestAsk.current = ask;
  const askAgain = useRef<() => void>(() => undefined);

  useEffect(() => {
    if (!key) {
      setAnswer(null);
      return;
    }
    let isActive = true;
    let state: 'waiting' | 'asking' | 'asking-old' | 'answered' = 'waiting';
    const run = () => {
      state = 'asking';
      latestAsk.current().then(
        (value) => {
          // Null means that another question came first, which has its own answer.
          if (!isActive || value === null) return;
          setAnswer((last) => (last?.key === key && JSON.stringify(last.value) === JSON.stringify(value) ? last : { key, value }));
          setFailedKey(null);
        },
        () => { if (isActive) setFailedKey(key); },
      ).finally(() => {
        const isOld = state === 'asking-old';
        state = 'answered';
        if (isActive && isOld) run();
      });
    };
    const timer = window.setTimeout(run, typingPauseMs);
    askAgain.current = () => {
      if (state === 'answered') run();
      else if (state === 'asking') state = 'asking-old';
    };
    return () => {
      isActive = false;
      askAgain.current = () => undefined;
      window.clearTimeout(timer);
    };
  }, [key, attempt]);

  useEffect(() => { askAgain.current(); }, [version]);

  const hasFailed = failedKey === key && key !== '';
  return {
    answer: key ? answer?.value ?? null : null,
    isCurrent: answer?.key === key,
    isBusy: key !== '' && answer?.key !== key && !hasFailed,
    hasFailed,
    retry: () => {
      setFailedKey(null);
      setAttempt((count) => count + 1);
    },
  };
}
