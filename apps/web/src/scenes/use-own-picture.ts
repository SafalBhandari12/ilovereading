import { useEffect, useState } from 'react';
import type { SceneFileStore } from './file-store';

/** Address of a stored picture while it is shown. The address is given back as soon as it is no longer needed. */
export function useOwnPicture(id: string | null, store: SceneFileStore) {
  const [shown, setShown] = useState<{ id: string; url: string | null }>();

  useEffect(() => {
    if (id === null) return;
    let url: string | null = null;
    let isGone = false;
    store.get(id).catch(() => null).then((file) => {
      if (isGone) return;
      url = file && URL.createObjectURL(file);
      setShown({ id, url });
    });
    return () => {
      isGone = true;
      if (url) URL.revokeObjectURL(url);
      setShown(undefined);
    };
  }, [id, store]);

  return { url: shown?.id === id ? shown.url : null, isMissing: shown?.id === id && shown.url === null };
}
