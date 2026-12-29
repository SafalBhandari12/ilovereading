import { useCallback, useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';

const pauseMs = 3500;
/** A mouse at rest can report tiny moves. */
const moveDistance = 4;
/** Above the original pages the notices are a bar as well. */
const barsOf = '.reader-top, .reflow-footer, .reader-tools, .reader-preparation, .original-header, .original-bar, [data-mode="original"] > .reader-notices';
/** A list that was opened with the mouse has no visible focus, and the pointer is no longer over its bar. Older browsers cannot tell. */
const openList = CSS.supports('selector(select:open)') ? 'select:open' : null;

/** After a tap the last button stays hovered on a touch screen. */
const canHover = window.matchMedia('(hover: hover)');

/** Somebody is busy with words, a menu or a link on the pages. */
const isChoosing = (root: HTMLElement | null) => (
  window.getSelection()?.isCollapsed === false || root?.querySelector('.reflow-menu, .original-card') != null
);

/**
 * Whether the bars of the reader are shown. With `isAuto` they leave after a pause and come back with a
 * tap, a mouse move or keyboard focus. They stay while something in them has the focus, while words are
 * selected or a menu is open, and while `isHeld`.
 */
export function useControls(root: RefObject<HTMLElement | null>, { isAuto, isHeld }: { isAuto: boolean; isHeld: boolean }) {
  const [isShown, setIsShown] = useState(true);
  const timer = useRef(0);
  const isBusy = useRef(isHeld);
  isBusy.current = isHeld;

  const wait = useCallback(() => {
    window.clearTimeout(timer.current);
    if (!isAuto) return;
    timer.current = window.setTimeout(function hide() {
      const bars = [...root.current?.querySelectorAll(barsOf) ?? []];
      const isUsed = isBusy.current || isChoosing(root.current)
        || bars.some((bar) => (canHover.matches && bar.matches(':hover')) || bar.querySelector(':focus-visible') || (openList && bar.querySelector(openList)));
      if (isUsed) timer.current = window.setTimeout(hide, pauseMs);
      else setIsShown(false);
    }, pauseMs);
  }, [isAuto, root]);

  const show = useCallback(() => {
    setIsShown(true);
    wait();
  }, [wait]);

  const toggle = useCallback(() => {
    window.clearTimeout(timer.current);
    setIsShown((shown) => !shown || isBusy.current);
    wait();
  }, [wait]);

  useEffect(() => {
    show();
    return () => window.clearTimeout(timer.current);
  }, [show, isHeld]);

  useEffect(() => {
    const element = root.current;
    if (!element || !isAuto) return;
    let last: { x: number; y: number } | null = null;
    const onMove = ({ pointerType, clientX: x, clientY: y, buttons }: PointerEvent) => {
      if (pointerType === 'touch' || buttons !== 0) return;
      if (last && Math.hypot(x - last.x, y - last.y) > moveDistance) show();
      last = { x, y };
    };
    const onFocus = ({ target }: FocusEvent) => {
      if ((target as Element).closest(`${barsOf}, .reader-panel`)) show();
    };
    element.addEventListener('pointermove', onMove);
    element.addEventListener('focusin', onFocus);
    return () => {
      element.removeEventListener('pointermove', onMove);
      element.removeEventListener('focusin', onFocus);
    };
  }, [isAuto, root, show]);

  return { isShown: isShown || !isAuto || isHeld, toggle };
}
