import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';

type Point = { x: number; y: number };

const swipeLength = 48;
const swipeStart = 10;
/** A notch of a mouse wheel is about 100, a pinch on a touchpad sends many small ones. */
const wheelSpeed = 0.0025;
const longestWheelStep = 60;

const between = (a: Touch, b: Touch) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);

/** Safari reports a pinch on a touchpad with events of its own. */
type SafariGesture = Event & { scale: number; clientX: number; clientY: number };

/**
 * Ctrl and wheel, pinching and swiping. Two fingers always zoom the pages and never the app
 * around them. A swipe turns a page only where pages are shown one by one and nothing can be
 * moved sideways.
 */
export function useGestures({ scroller, isPaged, onZoom, zoomNow, onSwipe }: {
  scroller: RefObject<HTMLElement | null>;
  isPaged: boolean;
  /** The point is measured from the corner of the pages. */
  onZoom: (zoom: number, point: Point) => void;
  zoomNow: () => number;
  onSwipe: (direction: 1 | -1) => void;
}) {
  const latest = useRef({ isPaged, onZoom, zoomNow, onSwipe });
  latest.current = { isPaged, onZoom, zoomNow, onSwipe };

  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const controller = new AbortController();
    const options = { signal: controller.signal, passive: false };
    const pointAt = (x: number, y: number): Point => {
      const area = element.getBoundingClientRect();
      return { x: x - area.left, y: y - area.top };
    };

    element.addEventListener('wheel', (event) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const pixels = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? event.deltaY * 33 : event.deltaY;
      const step = Math.min(longestWheelStep, Math.max(-longestWheelStep, pixels));
      latest.current.onZoom(latest.current.zoomNow() * Math.exp(-step * wheelSpeed), pointAt(event.clientX, event.clientY));
    }, options);

    let pinch: { distance: number; zoom: number } | null = null;
    let swipe: (Point & { isClaimed: boolean }) | null = null;
    element.addEventListener('touchstart', (event) => {
      const [first, second] = event.touches;
      if (first && second && event.touches.length === 2) {
        event.preventDefault();
        swipe = null;
        pinch = { distance: Math.max(1, between(first, second)), zoom: latest.current.zoomNow() };
      } else if (first && event.touches.length === 1) {
        const isWide = element.scrollWidth > element.clientWidth + 1;
        swipe = latest.current.isPaged && !isWide ? { x: first.clientX, y: first.clientY, isClaimed: false } : null;
      }
    }, options);
    element.addEventListener('touchmove', (event) => {
      const [first, second] = event.touches;
      if (pinch && first && second) {
        event.preventDefault();
        latest.current.onZoom(
          pinch.zoom * between(first, second) / pinch.distance,
          pointAt((first.clientX + second.clientX) / 2, (first.clientY + second.clientY) / 2),
        );
        return;
      }
      if (!swipe || !first) return;
      const [x, y] = [Math.abs(first.clientX - swipe.x), Math.abs(first.clientY - swipe.y)];
      const isSelecting = document.getSelection()?.isCollapsed === false;
      if (!swipe.isClaimed && (isSelecting || y > Math.max(x, swipeStart))) swipe = null;
      else if (x > swipeStart) swipe.isClaimed = true;
      if (swipe?.isClaimed && event.cancelable) event.preventDefault();
    }, options);
    element.addEventListener('touchend', (event) => {
      if (event.touches.length < 2) pinch = null;
      const last = event.changedTouches[0];
      if (swipe?.isClaimed && last && Math.abs(last.clientX - swipe.x) >= swipeLength) {
        latest.current.onSwipe(last.clientX < swipe.x ? 1 : -1);
      }
      if (event.touches.length === 0) swipe = null;
    }, options);
    element.addEventListener('touchcancel', () => { pinch = null; swipe = null; }, options);

    let gestureZoom = 1;
    element.addEventListener('gesturestart', (event) => {
      event.preventDefault();
      gestureZoom = latest.current.zoomNow();
    }, options);
    element.addEventListener('gesturechange', (event) => {
      event.preventDefault();
      if (pinch) return;
      const { scale, clientX, clientY } = event as SafariGesture;
      latest.current.onZoom(gestureZoom * scale, pointAt(clientX, clientY));
    }, options);
    return () => controller.abort();
  }, [scroller]);
}
