import { useEffect, useState } from 'react';
import { Icon } from '../shell/icons';
import { texts } from './texts';

/** The size of a large scanned book. */
const lowBytes = 250 * 1024 * 1024;

/** A warning before the space runs out, looked up again whenever books come or go. */
export function LowSpace({ bookCount }: { bookCount: number }) {
  const [left, setLeft] = useState<number>();
  useEffect(() => {
    let isActive = true;
    navigator.storage.estimate().then(({ quota, usage = 0 }) => {
      if (isActive && quota !== undefined) setLeft(Math.max(0, quota - usage));
    }, () => undefined);
    return () => { isActive = false; };
  }, [bookCount]);
  if (left === undefined || left >= lowBytes) return null;
  return <p className="library-warning" role="note"><Icon name="warning" /><span>{texts.lowSpace(left)}</span></p>;
}
