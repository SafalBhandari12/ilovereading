import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { RefObject } from 'react';
import { layoutDocument } from './layout-document';
import type { BookLayout } from './layout-document';
import type { OpenBook } from './open-book';
import { bookGeometry, layoutKey } from './settings';
import type { ReaderSettings } from './settings';

function mediaStore(condition: string) {
  const query = window.matchMedia(condition);
  return {
    subscribe: (onChange: () => void) => {
      query.addEventListener('change', onChange);
      return () => query.removeEventListener('change', onChange);
    },
    read: () => query.matches,
  };
}

const reducedMotion = mediaStore('(prefers-reduced-motion: reduce)');
const forcedColors = mediaStore('(forced-colors: active)');

export const usePrefersReducedMotion = () => useSyncExternalStore(reducedMotion.subscribe, reducedMotion.read);
export const useForcedColors = () => useSyncExternalStore(forcedColors.subscribe, forcedColors.read);

export function useMedia(condition: string) {
  const [store] = useState(() => mediaStore(condition));
  return useSyncExternalStore(store.subscribe, store.read);
}

/** `quiet` changes are already visible on the page and are only announced. Problems stay until dismissed. */
export type ReaderMessage = {
  text: string;
  kind: 'quiet' | 'brief' | 'problem';
  /** Offers a way back. Such a message times itself, see ReaderToast. */
  undo?: { run: () => Promise<void>; isKeyboard: boolean } | undefined;
};

const briefTime = 3000;

export function useMessage() {
  const [message, setMessage] = useState<ReaderMessage | null>(null);
  useEffect(() => {
    if (!message || message.kind === 'problem' || message.undo) return;
    const timer = window.setTimeout(() => setMessage(null), briefTime);
    return () => window.clearTimeout(timer);
  }, [message]);
  return [message, setMessage] as const;
}

export type StageSize = { width: number; height: number };

/** Keeps the last real size while the reader is hidden, so coming back does not lay the book out again. */
export function useStageSize(stage: RefObject<HTMLElement | null>) {
  const [size, setSize] = useState<StageSize | null>(null);
  const [isShown, setIsShown] = useState(false);
  useLayoutEffect(() => {
    const element = stage.current;
    if (!element) return;
    const read = () => {
      const { clientWidth: width, clientHeight: height } = element;
      setIsShown(width > 0);
      if (width === 0) return;
      setSize((previous) => (previous?.width === width && previous.height === height ? previous : { width, height }));
    };
    read();
    let timer = 0;
    const observer = new ResizeObserver(() => {
      window.clearTimeout(timer);
      if (element.clientWidth === 0) read();
      else timer = window.setTimeout(read, 80);
    });
    observer.observe(element);
    return () => {
      window.clearTimeout(timer);
      observer.disconnect();
    };
  }, [stage]);
  return { size, isShown };
}

/** Keeps the previous pages until the new ones are complete, so the book never goes blank. */
export function useBookLayout(
  book: OpenBook, host: RefObject<HTMLElement | null>, stage: StageSize | null, isShown: boolean, settings: ReaderSettings,
  hasScene: boolean, start: { blockIndex: number; offset: number },
) {
  const [layout, setLayout] = useState<BookLayout | null>(null);
  const [state, setState] = useState<'ready' | 'slow' | 'error'>('ready');
  const moves = layoutKey(settings);
  const laidOut = useRef<{ wanted: string; book: OpenBook } | null>(null);
  const hasLayout = layout !== null;
  const latestStart = useRef(start);
  latestStart.current = start;

  useEffect(() => {
    if (!stage || !host.current || !isShown) return;
    const wanted = [stage.width, stage.height, hasScene, moves].join();
    if (laidOut.current?.wanted === wanted && laidOut.current.book === book) {
      setState('ready');
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    const slow = window.setTimeout(() => setState('slow'), 300);
    layoutDocument({
      document: book.document,
      host: host.current,
      geometry: bookGeometry(stage.width, stage.height, settings, hasScene),
      settings,
      facts: book.facts,
      signal,
      // A long book shows the pages around the place at once. They have no numbers until all pages are known.
      ...(!hasLayout && {
        first: {
          place: latestStart.current,
          show: (first: BookLayout) => {
            if (signal.aborted) return;
            setLayout(first);
            setState('slow');
          },
        },
      }),
    }).then((next) => {
      if (signal.aborted) return;
      laidOut.current = { wanted, book };
      setLayout(next);
      setState('ready');
    }).catch((error: unknown) => {
      if (!signal.aborted && !(error instanceof DOMException && error.name === 'AbortError')) setState('error');
    }).finally(() => window.clearTimeout(slow));
    return () => {
      window.clearTimeout(slow);
      controller.abort();
    };
    // `moves` stands for the settings. Paper and motion are not in it, because they do not move any text.
  }, [book, host, stage, isShown, moves, hasScene]);

  return { layout, state };
}
