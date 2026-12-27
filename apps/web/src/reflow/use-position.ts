import { useCallback, useEffect, useRef, useState } from 'react';
import type { Locator } from '../document/model';
import { displayName } from '../file-name';
import { explainUnsaved, toStorageError } from '../storage/errors';
import type { ReadingMode, ReadingPosition } from '../storage/reading';
import type { BookFile } from './book-file';

export type Place = Pick<ReadingPosition, 'mode' | 'locator'>;

/**
 * The reading place of one book. Each move is stored at once, because a closing tab does not wait for
 * a write. While one is being stored, only the latest of the next moves waits for its turn.
 */
export function usePosition(file: BookFile) {
  /** Undefined until it is loaded, and null for a book that was never read. */
  const [position, setPosition] = useState<Place | null>();
  const [problem, setProblem] = useState<string | null>(null);
  const waiting = useRef<Place | null>(null);
  const isWriting = useRef(false);
  const [isAdviceSeen, setIsAdviceSeen] = useState(false);
  const adviceSeen = useRef(false);

  useEffect(() => {
    let isActive = true;
    file.position().then(
      (loaded) => {
        if (!isActive) return;
        if (loaded?.adviceSeen) {
          adviceSeen.current = true;
          setIsAdviceSeen(true);
        }
        setPosition((moved) => moved ?? loaded ?? null);
      },
      () => { if (isActive) setPosition((moved) => moved ?? null); },
    );
    return () => { isActive = false; };
  }, [file]);

  const move = useCallback((mode: ReadingMode, locator: Locator) => {
    setPosition({ mode, locator });
    waiting.current = { mode, locator };
    if (isWriting.current) return;
    isWriting.current = true;
    void (async () => {
      for (let place = waiting.current; place; place = waiting.current) {
        waiting.current = null;
        try {
          await file.savePosition(place.mode, place.locator, adviceSeen.current);
          setProblem(null);
        } catch (error) {
          setProblem(`Your place could not be saved. ${explainUnsaved(toStorageError(error).code, displayName(file.name))}`);
        }
      }
      isWriting.current = false;
    })();
  }, [file]);

  /** Moves without storing it, for what the reader did not choose. */
  const show = useCallback((mode: ReadingMode, locator: Locator) => setPosition({ mode, locator }), []);

  /** Stored with the next move. */
  const answerAdvice = useCallback(() => {
    adviceSeen.current = true;
    setIsAdviceSeen(true);
  }, []);

  return { position, problem, move, show, isAdviceSeen, answerAdvice };
}
