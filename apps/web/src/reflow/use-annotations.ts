import { useCallback, useEffect, useState } from 'react';
import type { Locator } from '../document/model';
import { displayName } from '../file-name';
import { onRemoteChange } from '../storage/changes';
import { explainUnsaved, toStorageError } from '../storage/errors';
import type { Annotation } from '../storage/reading';
import type { BookFile } from './book-file';

/** Highlights of one book. Each change is stored first and shown after that, so nothing only looks saved. */
export function useAnnotations(file: BookFile) {
  const [annotations, setAnnotations] = useState<readonly Annotation[]>([]);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let isActive = true;
    const load = () => {
      file.annotations().then(
        (loaded) => {
          if (!isActive) return;
          setAnnotations(loaded);
          setProblem(null);
        },
        () => { if (isActive) setProblem('The highlights of this book could not be loaded. Reload to try again.'); },
      );
    };
    if (file.id === null) return;
    load();
    const stop = onRemoteChange((change) => { if (change.kind === 'annotations' && change.bookId === file.id) load(); });
    return () => {
      isActive = false;
      stop();
    };
  }, [file]);

  const failure = useCallback((what: string, error: unknown) => (
    `${what} ${explainUnsaved(toStorageError(error).code, displayName(file.name))}`
  ), [file]);

  /** Resolves to null when it is saved, or to what went wrong. */
  const add = useCallback(async (locator: Locator): Promise<string | null> => {
    try {
      const added = await file.addHighlight(locator);
      setAnnotations((previous) => [...previous.filter(({ id }) => id !== added.id), added]);
      return null;
    } catch (error) {
      return failure('The highlight was not saved.', error);
    }
  }, [file, failure]);

  const remove = useCallback(async (id: string): Promise<string | null> => {
    try {
      await file.removeAnnotation(id);
      setAnnotations((previous) => previous.filter((annotation) => annotation.id !== id));
      return null;
    } catch (error) {
      return failure('The highlight was not removed.', error);
    }
  }, [file, failure]);

  return { annotations, problem, add, remove };
}
