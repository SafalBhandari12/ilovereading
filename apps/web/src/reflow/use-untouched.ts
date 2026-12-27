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

/** Whether somebody is pressing something right now. What is under the finger must not go away before the click. */
export function usePressing() {
  const isPressing = useRef(false);
  useEffect(() => {
    const press = () => { isPressing.current = true; };
    const release = () => { isPressing.current = false; };
    const ends = ['pointerup', 'pointercancel'] as const;
    document.addEventListener('pointerdown', press, true);
    for (const kind of ends) document.addEventListener(kind, release, true);
    return () => {
      document.removeEventListener('pointerdown', press, true);
      for (const kind of ends) document.removeEventListener(kind, release, true);
    };
  }, []);
  return isPressing;
}
