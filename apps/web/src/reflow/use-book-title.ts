import { useEffect, useState } from 'react';
import { onAnyChange } from '../storage/changes';
import { getDetails, markOpened, titleOf } from '../storage/details';
import type { BookFile } from './book-file';

/** The title that the library shows for this book. Opening the book is noted there as well. */
export function useBookTitle({ id, name }: BookFile) {
  const [title, setTitle] = useState(() => titleOf({ name }));

  useEffect(() => {
    if (id === null) return;
    let isActive = true;
    const load = () => {
      getDetails(id).then((details) => { if (isActive) setTitle(titleOf({ name }, details)); }, () => undefined);
    };
    load();
    // Only the order of the library depends on this, so a failure is not worth a word.
    markOpened(id).catch(() => undefined);
    const stop = onAnyChange(({ kind }) => { if (kind === 'details') load(); });
    return () => {
      isActive = false;
      stop();
    };
  }, [id, name]);

  return title;
}
