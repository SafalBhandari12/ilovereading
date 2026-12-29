import { useEffect } from 'react';
import type { RefObject } from 'react';

/** How long parts of the page may still grow after it was opened and push the wanted section away. */
const settleMs = 1500;

const sectionOf = (hash: string) => /^#settings\/([\w-]+)$/.exec(hash)?.[1] ?? null;

/** Brings the section that the address names into view, at the start and after each link to one. */
export function useAnchor(content: RefObject<HTMLElement | null>) {
  useEffect(() => {
    let stop: () => void = () => undefined;
    const go = () => {
      stop();
      const id = sectionOf(window.location.hash);
      const section = id && content.current?.querySelector<HTMLElement>(`section#${id}`);
      if (!section) return;
      const show = () => section.scrollIntoView({ block: 'start' });
      show();
      section.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true });
      const observer = new ResizeObserver(show);
      observer.observe(content.current!);
      const own = new AbortController();
      const timer = window.setTimeout(() => stop(), settleMs);
      stop = () => {
        observer.disconnect();
        own.abort();
        window.clearTimeout(timer);
      };
      // From the first move on, the page belongs to the person who reads it.
      for (const kind of ['wheel', 'touchstart', 'pointerdown', 'keydown']) window.addEventListener(kind, () => stop(), { signal: own.signal, passive: true });
    };
    go();
    window.addEventListener('hashchange', go);
    return () => {
      stop();
      window.removeEventListener('hashchange', go);
    };
  }, [content]);
}
