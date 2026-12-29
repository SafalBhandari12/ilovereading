import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, MouseEvent } from 'react';
import type { NormBox } from '../document/model';
import { pagesBeside, rotationOf } from './layout';
import type { PageBox } from './layout';
import { LinkCard } from './link-card';
import { resolveTarget } from './links';
import type { PageLink } from './links';
import './original.css';
import { PageBar } from './page-bar';
import { PageView } from './page-view';
import type { PageShared } from './page-view';
import { RenderQueue } from './render-queue';
import { texts } from './texts';
import { Thumbnails } from './thumbnails';
import type { OriginalMark, OriginalPlace, OriginalViewProps } from './types';
import { useGestures } from './use-gestures';
import { useTextSelection } from './use-text-selection';
import { useViewport } from './use-viewport';
import { ViewTools } from './view-tools';

const noMarks: readonly OriginalMark[] = [];
/** While scrolling, the place is saved when the pages rest. */
const reportMs = 150;
const messageMs = 6000;
const narrow = '(max-width: 40rem)';

const hasSelection = () => document.getSelection()?.isCollapsed === false;

/** The pages of the PDF as they are. Only those near the screen are in memory. */
export function OriginalView(props: OriginalViewProps) {
  const {
    pdf, pageIndex, startsLarge, highlights, onPage, onStarted, document: book,
    pageText, marks = noMarks, place, onSelection, onSelectionEnd, onHighlight, onTap, onPreviews, onPagesShown, settings, onSettings,
  } = props;
  const root = useRef<HTMLElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [queue] = useState(() => new RenderQueue());
  const [hasThumbnails, setHasThumbnails] = useState(false);
  const [link, setLink] = useState<{ address: string; element: HTMLElement } | null>(null);
  const [message, setMessage] = useState('');
  const [returnTo, setReturnTo] = useState<number | null>(null);
  const total = pdf.numPages;

  useEffect(() => {
    const hide = window.setTimeout(() => setMessage(''), messageMs);
    return () => window.clearTimeout(hide);
  }, [message]);

  useEffect(() => {
    if (!hasThumbnails) return;
    onPreviews?.(true);
    return () => onPreviews?.(false);
  }, [hasThumbnails, onPreviews]);

  const pressed = useRef<{ x: number; y: number; hadSelection: boolean } | null>(null);
  function onClick({ clientX, clientY, target }: MouseEvent<HTMLElement>) {
    const start = pressed.current;
    if (!start || start.hadSelection || hasSelection() || Math.hypot(clientX - start.x, clientY - start.y) > 6) return;
    if (!(target as Element).closest('button, a')) onTap?.();
  }

  const reported = useRef(pageIndex);
  const timer = useRef(0);
  const latest = useRef({ onPage, onPagesShown, onSettings });
  latest.current = { onPage, onPagesShown, onSettings };
  const onCurrent = useCallback((next: number, isJump: boolean) => {
    window.clearTimeout(timer.current);
    const report = () => {
      if (reported.current === next) return;
      reported.current = next;
      latest.current.onPage(next);
    };
    if (isJump) report();
    else timer.current = window.setTimeout(report, reportMs);
  }, []);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const { view, area, layout, sizes, current, near, settled, goTo, turn, zoomTo, zoomNow, arrange, isFast } = useViewport({
    pdf, scroller, start: pageIndex, onCurrent,
    initial: startsLarge
      ? { layout: settings?.layout ?? 'scroll', turns: settings?.turns ?? 0, zoom: 'large' }
      : settings ?? { layout: 'scroll', turns: 0, zoom: 'auto' },
  });
  const { register, held, isByKeyboard, onKey, selectPage } = useTextSelection({ scroller, book, onSelection, onSelectionEnd });

  // A page that somebody else chose, for example in the contents.
  useLayoutEffect(() => {
    if (pageIndex === reported.current) return;
    reported.current = pageIndex;
    void goTo({ pageIndex });
  }, [pageIndex, goTo]);

  useEffect(() => {
    if (!place) return;
    // The page that comes back through `pageIndex` must not move the view away from the box again.
    reported.current = place.pageIndex;
    latest.current.onPage(place.pageIndex);
    void goTo(place);
  }, [place, goTo]);

  const isFirstView = useRef(true);
  useEffect(() => {
    if (isFirstView.current) isFirstView.current = false;
    else if (view.zoom !== 'large') latest.current.onSettings?.({ ...view, zoom: view.zoom });
  }, [view]);

  const onScreen = layout && area ? layout.pagesBetween(settled.top, settled.top + area.height) : [];
  const onScreenKey = onScreen.join();
  useEffect(() => {
    if (onScreenKey) latest.current.onPagesShown?.(onScreenKey.split(',').map(Number));
  }, [onScreenKey]);

  const focusPages = useCallback(() => scroller.current?.focus({ preventScroll: true }), []);

  function choose(wanted: number) {
    onStarted();
    const [first] = pagesBeside(wanted, total, view.layout);
    if (first !== undefined) void goTo({ pageIndex: first }, { isSmooth: true });
  }

  function turnPage(direction: 1 | -1) {
    onStarted();
    return turn(direction);
  }

  const currentPage = useRef(current);
  currentPage.current = current;
  const follow = useCallback(async (target: Promise<OriginalPlace | null> | OriginalPlace) => {
    const from = currentPage.current;
    const found = await target;
    if (!found) {
      setMessage(texts.linkBroken);
      return;
    }
    if (found.pageIndex !== from) setReturnTo(from);
    focusPages();
    void goTo(found, { align: 'top' });
  }, [focusPages, goTo]);
  const onLink = useCallback((link: PageLink, element: HTMLElement) => {
    setMessage('');
    if (link.kind === 'outside') setLink({ address: link.address, element });
    else if (link.kind === 'inside') void follow(resolveTarget(pdf, link.target));
    else {
      const page = { FirstPage: 0, LastPage: total - 1, NextPage: currentPage.current + 1, PrevPage: currentPage.current - 1 }[link.step];
      void follow({ pageIndex: Math.min(total - 1, Math.max(0, page)) });
    }
  }, [follow, pdf, total]);

  const shared = useMemo<PageShared>(() => ({
    pdf, queue, isFast, scroller, pageText, onText: register, onLink, onHighlight,
  }), [pdf, queue, isFast, pageText, register, onLink, onHighlight]);

  useGestures({
    scroller, isPaged: view.layout !== 'scroll', zoomNow,
    onZoom: (zoom, point) => {
      onStarted();
      zoomTo(zoom, point);
    },
    onSwipe: turnPage,
  });

  function onKeyDown(event: KeyboardEvent<HTMLElement>) {
    onStarted();
    if (event.defaultPrevented || (event.target as HTMLElement).closest('input, select, .original-card')) return;
    const element = scroller.current;
    if (!element) return;
    const isInPages = element.contains(event.target as Node);
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'a' && isInPages) {
      if (selectPage(current)) event.preventDefault();
      return;
    }
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (onKey(event)) {
      event.preventDefault();
      return;
    }
    if (event.key === '+' || event.key === '=') zoomStep(1);
    else if (event.key === '-') zoomStep(-1);
    else if (event.key === '0') zoomTo('auto');
    else if (event.shiftKey && event.key !== ' ') return;
    else if (!moveByKey(event, element)) return;
    event.preventDefault();
  }

  function zoomStep(direction: 1 | -1) {
    const button = root.current?.querySelector<HTMLButtonElement>(`[aria-keyshortcuts="${direction === 1 ? '+' : '-'}"]`);
    button?.click();
  }

  /** Returns false for keys that the browser handles, such as scrolling. */
  function moveByKey({ key, shiftKey, target }: KeyboardEvent, element: HTMLElement) {
    const isWide = element.scrollWidth > element.clientWidth + 1;
    if (key === 'ArrowRight' || key === 'ArrowLeft') {
      // An enlarged page needs these keys to be moved sideways.
      if (isWide) return false;
      turnPage(key === 'ArrowRight' ? 1 : -1);
      return true;
    }
    if (target !== element) return false;
    if (key === 'Home' || key === 'End') {
      choose(key === 'Home' ? 0 : total - 1);
      return true;
    }
    if (view.layout === 'scroll') return false;
    const isDown = key === 'PageDown' || (key === ' ' && !shiftKey);
    if (!isDown && key !== 'PageUp' && key !== ' ') return false;
    const canScroll = layout !== null && (isDown ? element.scrollTop < layout.rest.to - 1 : element.scrollTop > layout.rest.from + 1);
    if (canScroll) return false;
    turnPage(isDown ? 1 : -1);
    return true;
  }

  const byPage = useMemo(() => ({ highlights: group(highlights), marks: group(marks) }), [highlights, marks]);
  const drawn = new Set(near);
  const pages = layout && sizes ? [...new Set([...near, ...held])].sort((a, b) => a - b).flatMap((index) => layout.boxOf(index) ?? []) : [];
  const shownPages = pagesBeside(current, total, view.layout);

  return (
    <section
      ref={root} className="original" aria-label={texts.view} onKeyDown={onKeyDown} onPointerDown={onStarted} onWheel={onStarted}
    >
      <header className="original-header">
        <ViewTools
          view={view} zoomNow={zoomNow()} hasThumbnails={hasThumbnails} onThumbnails={() => setHasThumbnails(!hasThumbnails)}
          onZoom={(zoom) => zoomTo(zoom)} onLayout={(next) => arrange({ layout: next })}
          onRotate={() => arrange({ turns: ((view.turns + 1) % 4) as 0 | 1 | 2 | 3 })}
        />
      </header>
      <div className="original-body">
        {hasThumbnails && (
          <Thumbnails
            pdf={pdf} queue={queue} current={current} turns={view.turns}
            onChoose={(index) => {
              choose(index);
              if (!window.matchMedia(narrow).matches) return;
              setHasThumbnails(false);
              focusPages();
            }}
            onClose={() => {
              setHasThumbnails(false);
              root.current?.querySelector<HTMLElement>(`[aria-label="${texts.thumbnails}"]`)?.focus();
            }}
          />
        )}
        <div
          ref={scroller} className="original-scroll" data-view-focus tabIndex={0} role="group" aria-label={texts.area(current + 1)}
          data-layout={view.layout} onClick={onClick}
          onPointerDown={({ clientX: x, clientY: y }) => { pressed.current = { x, y, hadSelection: hasSelection() }; }}
        >
          {layout && sizes && area ? (
            <div className="original-content" style={{ width: layout.width, height: layout.height }}>
              {pages.map((box) => (
                <PageView
                  key={box.pageIndex} shared={shared} box={box} isDrawn={drawn.has(box.pageIndex)}
                  rotation={rotationOf(sizes.known.get(box.pageIndex) ?? sizes.usual, view.turns)}
                  seen={partOnScreen(box, settled, area)} distance={Math.abs(box.pageIndex - current)}
                  highlights={byPage.highlights.get(box.pageIndex) ?? []} marks={byPage.marks.get(box.pageIndex) ?? []}
                />
              ))}
            </div>
          ) : <p className="original-opening">{texts.opening}</p>}
        </div>
        {link && (
          <LinkCard
            address={link.address}
            onClose={() => {
              setLink(null);
              if (link.element.isConnected) link.element.focus({ preventScroll: true });
              else focusPages();
            }}
          />
        )}
      </div>
      <p role="status" className={isByKeyboard || message ? 'original-message' : 'original-hidden'}>{isByKeyboard ? texts.selectWords : message}</p>
      <PageBar
        pages={shownPages} total={total} returnTo={returnTo} onTurn={turnPage}
        onGoTo={(wanted) => {
          focusPages();
          choose(wanted);
        }}
        onReturn={() => {
          focusPages();
          if (returnTo !== null) choose(returnTo);
          setReturnTo(null);
        }}
      />
    </section>
  );
}

function group<T extends { pageIndex: number }>(items: readonly T[]) {
  const pages = new Map<number, T[]>();
  for (const item of items) {
    const page = pages.get(item.pageIndex);
    if (page) page.push(item);
    else pages.set(item.pageIndex, [item]);
  }
  return pages;
}

function partOnScreen(box: PageBox, scroll: { left: number; top: number }, area: { width: number; height: number }): NormBox | null {
  const part: NormBox = [
    Math.max(0, (scroll.left - box.left) / box.width), Math.max(0, (scroll.top - box.top) / box.height),
    Math.min(1, (scroll.left + area.width - box.left) / box.width), Math.min(1, (scroll.top + area.height - box.top) / box.height),
  ];
  return part[2] > part[0] && part[3] > part[1] ? part : null;
}
