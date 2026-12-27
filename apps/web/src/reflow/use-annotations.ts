import { useCallback, useEffect, useMemo, useState } from 'react';
import { displayName } from '../file-name';
import { onAnyChange } from '../storage/changes';
import { explainUnsaved, toStorageError } from '../storage/errors';
import type { Annotation, NewAnnotation } from '../storage/reading';
import type { AnnotationChange, BookFile } from './book-file';
import { readerTexts as texts } from './reader-texts';

/** Highlights, notes and bookmarks of one book. Each change is stored first and shown after that, so nothing only looks saved. */
export function useAnnotations(file: BookFile) {
  const [annotations, setAnnotations] = useState<readonly Annotation[]>([]);
  const [problem, setProblem] = useState<string | null>(null);

  useEffect(() => {
    let isActive = true;
    // The notes of all books can change this one's too, in this tab or in another.
    const load = () => {
      file.annotations().then(
        (loaded) => {
          if (!isActive) return;
          setAnnotations(loaded);
          setProblem(null);
        },
        () => { if (isActive) setProblem(texts.notesNotLoaded); },
      );
    };
    if (file.id === null) return;
    load();
    const stop = onAnyChange((change) => { if (change.kind === 'annotations' && change.bookId === file.id) load(); });
    return () => {
      isActive = false;
      stop();
    };
  }, [file]);

  /** These fail like the storage does, for parts that say themselves what went wrong. */
  const strict = useMemo(() => {
    const show = (changed: Annotation) => {
      setAnnotations((previous) => (previous.some(({ id }) => id === changed.id)
        ? previous.map((annotation) => (annotation.id === changed.id ? changed : annotation))
        : [...previous, changed]));
    };
    return {
      add: async (annotation: NewAnnotation) => show(await file.addAnnotation(annotation)),
      change: async (id: string, changed: AnnotationChange) => show(await file.changeAnnotation(id, changed)),
      remove: async (id: string) => {
        await file.removeAnnotation(id);
        setAnnotations((previous) => previous.filter((annotation) => annotation.id !== id));
      },
      restore: async (annotation: Annotation) => {
        await file.restoreAnnotation(annotation);
        show(annotation);
      },
    };
  }, [file]);

  /** Resolves to null when the change is saved, or to what went wrong. */
  const told = useCallback(async (what: string, change: Promise<void>): Promise<string | null> => {
    try {
      await change;
      return null;
    } catch (error) {
      return `${what} ${explainUnsaved(toStorageError(error).code, displayName(file.name))}`;
    }
  }, [file]);

  const add = useCallback((annotation: NewAnnotation) => told(
    annotation.kind === 'bookmark' ? texts.bookmarkNotSaved : texts.highlightNotSaved, strict.add(annotation),
  ), [strict, told]);
  const change = useCallback((id: string, changed: AnnotationChange) => told(texts.highlightNotChanged, strict.change(id, changed)), [strict, told]);
  const remove = useCallback((id: string, kind: Annotation['kind'] = 'highlight') => told(
    kind === 'bookmark' ? texts.bookmarkNotRemoved : texts.highlightNotRemoved, strict.remove(id),
  ), [strict, told]);

  const restore = useCallback((annotation: Annotation) => told(texts.notPutBack, strict.restore(annotation)), [strict, told]);

  return { annotations, problem, add, change, remove, restore, strict };
}
