import { memo, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ClipboardEvent, CSSProperties, KeyboardEvent, ReactNode, Ref, RefObject } from 'react';
import type { Chapter } from '../document/chapters';
import type { Locator, TextRange } from '../document/model';
import { FactsContext, SourceContext } from './book-context';
import type { PageSource } from './book-context';
import { copiedText } from './copied-text';
import { rangesFromDom } from './dom-selection';
import type { PlacedHighlight } from './highlights';
import type { BlockHighlight } from './inline-text';
import type { BookLayout } from './layout-document';
import { createPosition, normalizeRanges, resolvePosition, sourcePageAt, sourcePagesOf } from './locator';
import type { OpenBook } from './open-book';
import { PageContent } from './page-content';
import { PagedView } from './paged-view';
import type { TurnHandle } from './paged-view';
import { firstTextOffset, pageAt } from './paginate';
import { paintRanges } from './paint-ranges';
import { useBookLayout, usePrefersReducedMotion, useStageSize } from './reader-hooks';
import type { StageSize } from './reader-hooks';
import { ReaderProgress } from './reader-progress';
import type { Stops } from './reader-progress';
import { readerTexts as texts } from './reader-texts';
import { ScrollView } from './scroll-view';
import type { Place, ScrolledTo, ScrollHandle } from './scroll-view';
import { SelectionMenu } from './selection-menu';
import type { MenuActions } from './selection-menu';
import { typography } from './settings';
import type { ReaderSettings } from './settings';
import { playTurn } from './turn-sound';
import { useHeldKeys } from './use-held-keys';
import type { BookKey } from './use-held-keys';
import { useSelection } from './use-selection';
import type { ReaderMenu } from './use-selection';

export type ReaderHandle = {
  /** Returns true when the key was for the book. */
  onKey: (event: KeyboardEvent) => boolean;
  focus: () => void;
};

/** What is on screen now. */
export type ShownText = { pdfPages: readonly number[]; bookmarkIds: readonly string[] };

/** A place that somebody asked for, from a search, a note or a chapter. A new object is a new request. */
export type Found = { ranges: readonly TextRange[] };

const foundMs = 2600;
const moveKeys: ReadonlySet<string> = new Set(['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown', 'PageDown', 'PageUp', 'Home', 'End']);

type Props = {
  book: OpenBook;
  /** False while the original pages are shown instead. */
  isActive: boolean;
  settings: ReaderSettings;
  hasScene: boolean;
  backdrop: ReactNode;
  /** Changes when `position` was set from outside, so that the text has to move there. */
  jumps: number;
  position: Locator | null;
  onPosition: (position: Locator) => void;
  marks: readonly PlacedHighlight[];
  chapters: readonly Chapter[];
  found: Found | null;
  /** Words that stay marked while a panel works on them. */
  held: readonly TextRange[] | null;
  /** Where the reader was before the last jump. */
  before: Locator | null;
  /** Filled with what ends a turn under way. Whoever leads to another place calls it first. */
  endTurn: RefObject<(() => void) | null>;
  onLeave: () => void;
  onReturn: () => void;
  onShown: (shown: ShownText) => void;
  onLayout: (layout: BookLayout, stage: StageSize) => void;
  onTap: () => void;
  onOriginal: (pageIndex: number, isLarge: boolean) => void;
  onPlaceLost: () => void;
  /** `done` clears the selection and gives the focus back to the page. */
  menuFor: (menu: ReaderMenu, done: () => void) => MenuActions | null;
  ref: Ref<ReaderHandle>;
};

/** The text of an open book on its pages, and the bar that says where in it the reader is. */
export const Reader = memo(function Reader({
  book, isActive, settings, hasScene, backdrop, jumps, position, onPosition, marks, chapters, found, held, before, endTurn,
  onLeave, onReturn, onShown, onLayout, onTap, onOriginal, onPlaceLost, menuFor, ref,
}: Props) {
  const { document: text, pdf, facts, soFar } = book;
  const { blocks } = text;
  const stage = useRef<HTMLDivElement>(null);
  const measureHost = useRef<HTMLDivElement>(null);
  const turns = useRef<TurnHandle>(null);
  const scrolling = useRef<ScrollHandle>(null);
  const [scrolled, setScrolled] = useState<ScrolledTo | null>(null);

  const { size: stageSize, isShown } = useStageSize(stage);
  const prefersReducedMotion = usePrefersReducedMotion();
  const { menu, menuElement, isKeyboardMode, clear, onKey, openHighlight } = useSelection(text, stage);

  const highlightsByBlock = useMemo(() => {
    const map = new Map<string, BlockHighlight[]>();
    for (const { id, kind, color, hasNote, ranges } of marks) {
      if (kind === 'bookmark') continue;
      for (const range of ranges ?? []) {
        map.set(range.blockId, [...map.get(range.blockId) ?? [], { id, range, color, hasNote }]);
      }
    }
    return map;
  }, [marks]);
  const source = useMemo<PageSource>(() => ({ pdf, viewOriginal: onOriginal }), [pdf, onOriginal]);
  const indexById = useMemo(() => new Map(blocks.map(({ id }, index) => [id, index])), [blocks]);

  const resolved = useMemo(() => position && resolvePosition(text, position), [position, text]);
  const place = useMemo<Place>(() => {
    const blockIndex = resolved ? indexById.get(resolved.range.blockId) : undefined;
    if (resolved && blockIndex !== undefined) return { blockIndex, offset: resolved.range.start };
    // A page without any text lies between two others, and not at the start of the book.
    const pageIndex = position?.source[0]?.pageIndex ?? 0;
    const next = blocks.findIndex(({ sources }) => sources.some((source) => source.pageIndex >= pageIndex));
    return { blockIndex: Math.max(0, next === -1 && !soFar ? blocks.length - 1 : next), offset: 0 };
  }, [resolved, indexById, position, blocks, soFar]);

  const { layout, state: layoutState } = useBookLayout(book, measureHost, stageSize, isShown, settings, hasScene, place);

  // A quoted place that is gone is worth a word. One that only names a page was never exact, and one on a
  // page that is not ready yet is not gone.
  const isPart = soFar !== null;
  const isLater = isPart && (position?.source[0]?.pageIndex ?? 0) >= soFar.pages;
  const isLost = useRef(position !== null && position.quote.exact !== '' && !resolved?.isExact && !isLater);
  useEffect(() => {
    if (!isLost.current) return;
    isLost.current = false;
    onPlaceLost();
  }, [onPlaceLost]);

  const isPartial = layout?.isPartial === true;
  const isScroll = layout?.geometry.mode === 'scroll';
  const pagesPerSpread = layout?.geometry.pagesPerSpread ?? 1;
  const pageCount = layout?.pages.length ?? 0;
  const pageOf = useCallback(
    ({ blockIndex, offset }: Place) => (layout ? pageAt(layout.pages, blockIndex, offset) : 0), [layout],
  );
  const currentPage = pageOf(place);
  const spread = Math.floor(currentPage / pagesPerSpread);
  const spreadCount = Math.ceil(pageCount / pagesPerSpread);
  const firstShown = spread * pagesPerSpread;
  const lastShown = Math.min(pageCount, firstShown + pagesPerSpread) - 1;

  const moveTo = useCallback((next: Place) => {
    const block = blocks[next.blockIndex];
    const moved = block && createPosition(text, block.id, next.offset);
    if (moved) onPosition(moved);
  }, [blocks, text, onPosition]);

  const land = useCallback((nextSpread: number) => {
    const first = layout?.pages[nextSpread * pagesPerSpread]?.fragments
      .find(({ start, end, blockIndex }) => end > start || blocks[blockIndex]?.type === 'region');
    if (first) moveTo({ blockIndex: first.blockIndex, offset: firstTextOffset(blocks, first) });
  }, [blocks, layout, moveTo, pagesPerSpread]);

  // Moving the scrolling view from outside needs a new start.
  const [ownJumps, setOwnJumps] = useState(0);
  const jumpToStop = (stop: number) => {
    clear();
    onLeave();
    land(stop);
    if (isScroll) setOwnJumps((count) => count + 1);
  };

  const area = useMemo(
    () => ({ width: layout?.geometry.contentWidth ?? 0, height: layout?.geometry.contentHeight ?? 0 }), [layout],
  );
  const renderPage = (page: number) => (
    <PageContent
      blocks={blocks} fragments={layout?.pages[page]?.fragments ?? []} area={area}
      highlights={highlightsByBlock} onHighlight={openHighlight}
    />
  );

  // A new layout gets new page elements, so an open menu would point at nothing.
  useLayoutEffect(() => clear(), [layout, clear]);
  useEffect(() => { if (layout && stageSize) onLayout(layout, stageSize); }, [layout, stageSize, onLayout]);

  const focusStage = useCallback(() => stage.current?.focus({ preventScroll: true }), []);
  const done = useCallback(() => {
    clear();
    focusStage();
  }, [clear, focusStage]);

  // The browser drops the focus to the page when its element goes away, for example a link on
  // a page that was laid out again. Then the arrow keys would stop turning pages.
  const lastFocused = useRef<Element | null>(null);
  useEffect(() => {
    if (document.activeElement !== document.body || !lastFocused.current || lastFocused.current.isConnected) return;
    lastFocused.current = null;
    focusStage();
  });

  useEffect(() => {
    paintRanges('reader-held', stage.current, held);
    return () => paintRanges('reader-held', null, null);
  }, [held, layout, spread]);

  const greeted = useRef<Found | null>(null);
  const foundTimer = useRef(0);
  useEffect(() => {
    if (!found || !layout || !isActive || greeted.current === found) return;
    greeted.current = found;
    paintRanges('reader-found', stage.current, found.ranges);
    window.clearTimeout(foundTimer.current);
    foundTimer.current = window.setTimeout(() => paintRanges('reader-found', null, null), foundMs);
  }, [found, layout, isActive]);
  useEffect(() => () => {
    window.clearTimeout(foundTimer.current);
    paintRanges('reader-found', null, null);
  }, []);

  function go(direction: 1 | -1) {
    if (menu) clear();
    if (isScroll) scrolling.current?.scrollByScreen(direction);
    else turns.current?.turn(direction);
  }

  function goToEnd(end: 'first' | 'last') {
    onLeave();
    if (isScroll) scrolling.current?.scrollToEnd(end);
    else land(end === 'first' ? 0 : spreadCount - 1);
  }

  /** Returns true when the key moved the reader. */
  function onMoveKey(key: string, isOnStage: boolean) {
    if (key === 'ArrowRight' || key === 'PageDown') go(1);
    else if (key === 'ArrowLeft' || key === 'PageUp') go(-1);
    else if (isOnStage && key === 'Home') goToEnd('first');
    else if (isOnStage && key === 'End') goToEnd('last');
    else if (isOnStage && isScroll && key === 'ArrowDown') scrolling.current?.scrollByLine(1);
    else if (isOnStage && isScroll && key === 'ArrowUp') scrolling.current?.scrollByLine(-1);
    else return false;
    return true;
  }

  /** Returns true when the key was for the book. */
  function takeKey(pressed: BookKey) {
    if (pressed.isOnStage && onKey(pressed)) return true;
    // A page must never turn under a selection.
    if (menu !== null || pressed.shiftKey || window.getSelection()?.isCollapsed === false) return false;
    return onMoveKey(pressed.key, pressed.isOnStage);
  }

  /** The first pages of a long book have an end of their own, which is not where these keys lead. */
  function isTooEarly({ key }: BookKey) {
    if (layoutState === 'error') return false;
    if (!layout) return true;
    if (key === 'Enter') return turns.current?.isTurning() ?? false;
    if (!isPartial || menu || isKeyboardMode) return false;
    if (key === 'Home' || key === 'End') return true;
    const direction = key === 'ArrowRight' || key === 'PageDown' ? 1 : key === 'ArrowLeft' || key === 'PageUp' ? -1 : null;
    return direction !== null && turns.current?.canTurn(direction) === false;
  }
  const { hold, wake, forget } = useHeldKeys({ isTooEarly, take: takeKey });
  useEffect(wake, [layout, layoutState, wake]);
  useEffect(() => { if (!isActive) forget(); }, [isActive, forget]);

  function handleKey(event: KeyboardEvent) {
    const target = event.target as HTMLElement;
    if (event.key === 'Escape') {
      if (forget()) return true;
      if (!menu && !isKeyboardMode) return turns.current?.cancel() ?? false;
      done();
      return true;
    }
    // Sliders and radio buttons need the arrow keys, and a button needs Enter.
    if (target.closest('input, textarea, .reflow-menu')) return false;
    const pressed = { key: event.key, shiftKey: event.shiftKey, isOnStage: target === stage.current };
    const isForPages = moveKeys.has(event.key) || (event.key === 'Enter' && pressed.isOnStage);
    return (isForPages && hold(pressed)) || takeKey(pressed);
  }
  useImperativeHandle(ref, () => ({ onKey: handleKey, focus: focusStage }));
  useImperativeHandle(endTurn, () => () => turns.current?.finish());

  // Lines that continue on the next page would otherwise be copied as separate paragraphs.
  function onCopy(event: ClipboardEvent<HTMLDivElement>) {
    const selection = window.getSelection();
    if (!stage.current || !selection || selection.isCollapsed) return;
    const ranges = normalizeRanges(text, rangesFromDom(stage.current, selection.getRangeAt(0)));
    if (!ranges) return;
    event.clipboardData.setData('text/plain', copiedText(text, ranges));
    event.preventDefault();
  }

  const placeBlock = blocks[place.blockIndex];
  const pdfPage = placeBlock ? sourcePageAt(placeBlock, place.offset) : null;
  const lastScrolled = Math.max(scrolled?.lastBlock ?? 0, place.blockIndex);
  const pdfPages = useMemo(() => {
    const fragments = !layout ? []
      : isScroll ? Array.from({ length: lastScrolled - place.blockIndex + 1 }, (_, index) => (
        { blockIndex: place.blockIndex + index, start: index === 0 ? place.offset : 0, end: Infinity }))
        : layout.pages.slice(firstShown, lastShown + 1).flatMap(({ fragments: shown }) => shown);
    return sourcePagesOf(blocks, fragments) ?? (pdfPage === null ? [] : [pdfPage]);
  }, [layout, isScroll, lastScrolled, place, firstShown, lastShown, blocks, pdfPage]);

  const bookmarks = useMemo(() => marks.flatMap(({ id, kind, ranges }) => {
    const blockIndex = kind === 'bookmark' && ranges?.[0] ? indexById.get(ranges[0].blockId) : undefined;
    return blockIndex === undefined ? [] : [{ id, place: { blockIndex, offset: ranges![0]!.start } }];
  }), [marks, indexById]);
  const bookmarkedPages = useMemo(() => new Set(bookmarks.map((bookmark) => pageOf(bookmark.place))), [bookmarks, pageOf]);
  const isBookmarkShown = ({ place: at }: (typeof bookmarks)[number]) => (isScroll
    ? at.blockIndex >= place.blockIndex && at.blockIndex <= lastScrolled
    : pageOf(at) >= firstShown && pageOf(at) <= lastShown);
  const shownKey = JSON.stringify({ pdfPages, bookmarkIds: bookmarks.filter(isBookmarkShown).map(({ id }) => id) } satisfies ShownText);
  useEffect(() => { if (layout) onShown(JSON.parse(shownKey) as ShownText); }, [shownKey, layout, onShown]);

  const chapterStarts = useMemo(() => chapters.flatMap(({ title, level, startBlockId }) => {
    const blockIndex = indexById.get(startBlockId);
    return blockIndex === undefined ? [] : [{ title, level, stop: Math.floor(pageOf({ blockIndex, offset: 0 }) / pagesPerSpread) }];
  }), [chapters, indexById, pageOf, pagesPerSpread]);
  const outermost = Math.min(...chapterStarts.map(({ level }) => level));

  const describe = (stop: number): ReturnType<Stops['describe']> => ({
    page: isScroll ? texts.share(spreadCount > 1 ? stop / (spreadCount - 1) : 1, isPart)
      : texts.pageOf(stop * pagesPerSpread + 1, Math.min(pageCount, (stop + 1) * pagesPerSpread), pageCount, isPart),
    chapter: chapterStarts.filter((chapter) => chapter.stop <= stop).at(-1)?.title ?? null,
  });

  const share = isScroll ? scrolled?.share ?? place.blockIndex / Math.max(1, blocks.length - 1) : (lastShown + 1) / Math.max(1, pageCount);
  const isReady = layout !== null && !isPartial;
  const isWaiting = !isReady || layoutState === 'slow';
  const status = isWaiting ? texts.laidOutPart
    : [isScroll ? texts.share(share, isPart) : texts.pageOf(firstShown + 1, lastShown + 1, pageCount, isPart), ...(pdfPages.length > 0 ? [texts.pdf(pdfPages)] : [])].join(' · ');
  const isAtStart = !layout || (isScroll ? share <= 0 : spread === 0);
  const isAtEnd = !layout || (isScroll ? share >= 1 : spread >= spreadCount - 1);

  const beforePlace = useMemo(() => {
    const range = before && resolvePosition(text, before)?.range;
    const blockIndex = range ? indexById.get(range.blockId) : undefined;
    return range && blockIndex !== undefined ? { blockIndex, offset: range.start } : null;
  }, [before, text, indexById]);
  const beforePage = beforePlace && pageOf(beforePlace);
  const goBack = isReady && beforePage !== null && (beforePage < firstShown || beforePage > lastShown)
    ? { label: isScroll ? texts.backToPlace : texts.backTo(beforePage + 1), go: () => { onReturn(); focusStage(); } } : null;

  const actions = menu && menuFor(menu, done);

  return (
    <div className="reader-surface" hidden={!isActive} onFocus={(event) => { lastFocused.current = event.target; }}>
      <div
        ref={stage} className={hasScene ? 'reflow-stage scene-host' : 'reflow-stage'} data-scene={hasScene || undefined} data-view-focus={isActive || undefined}
        data-texture={settings.texture || undefined} tabIndex={0} role="group" aria-label={texts.bookText} aria-describedby="reflow-keys"
        style={layout ? typography(layout.settings, layout.geometry) as CSSProperties : undefined}
        onCopy={onCopy}
      >
        {backdrop}
        <FactsContext value={facts}>
          <SourceContext value={source}>
            {layout && pageCount > 0 && (isScroll ? (
              <ScrollView
                key={`${layout.id}:${ownJumps}:${jumps}`} ref={scrolling} layout={layout} place={place} renderPage={renderPage}
                onPlace={moveTo} onShown={setScrolled} onTap={onTap}
              />
            ) : (
              <PagedView
                key={layout.id} ref={turns} layout={layout} spread={spread} renderPage={renderPage}
                style={prefersReducedMotion ? 'none' : settings.turn} speed={settings.turnSpeed} bookmarked={bookmarkedPages}
                onLand={land} onTap={onTap} onRest={wake} onTurn={() => { if (settings.turnSound) playTurn(settings.turnSpeed); }}
              />
            ))}
          </SourceContext>
        </FactsContext>
        {layout && pageCount === 0 && <p className={hasScene ? 'reflow-empty scene-plate' : 'reflow-empty'}>{texts.noText}</p>}
        {layoutState === 'error' && <p className={hasScene ? 'reflow-empty scene-plate' : 'reflow-empty'} role="alert">{texts.layoutFailed}</p>}
      </div>

      {menu && actions && <SelectionMenu ref={menuElement} place={menu.place} actions={actions} />}

      <ReaderProgress
        stops={isReady && pageCount > 0 ? {
          count: spreadCount, current: spread, describe,
          chapters: [...new Set(chapterStarts.filter(({ level }) => level === outermost).map(({ stop }) => stop))],
        } : null}
        status={status} isScroll={isScroll} isAtStart={isAtStart} isAtEnd={isAtEnd} goBack={goBack}
        onTurn={go} onStop={jumpToStop}
      />
      <p id="reflow-keys" className="reflow-keys" data-active={isKeyboardMode || undefined}>
        {isKeyboardMode ? texts.selectingKeys : isScroll ? texts.scrollKeys : texts.keys}
      </p>
      <div ref={measureHost} className="reflow-measure-host" aria-hidden="true" />
    </div>
  );
});
