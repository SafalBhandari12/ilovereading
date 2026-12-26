import { useEffect, useRef } from 'react';

const touches = ['keydown', 'pointerdown', 'wheel'] as const;

/** Whether nobody has done anything since the text came on screen, so that it can still go away. */
export function useUntouched(isReading: boolean) {
  const isUntouched = useRef(true);
  useEffect(() => {
    if (!isReading) return;
    isUntouched.current = true;
    const touch = () => { isUntouched.current = false; };
    for (const kind of touches) document.addEventListener(kind, touch, { capture: true, passive: true });
    return () => { for (const kind of touches) document.removeEventListener(kind, touch, true); };
  }, [isReading]);
  return isUntouched;
}
