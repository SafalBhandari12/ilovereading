import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ClipboardEvent, CSSProperties, KeyboardEvent } from 'react';
import type { Locator, TextRange } from '../document/model';
import { ActionButton } from '../action-button';
import type { BookText } from './build-text';
import { ChapterList } from './chapter-list';
import { copiedText } from './copied-text';
import { coverageNotes, formatPages, plainSummary } from './coverage-notes';
import { rangesFromDom } from './dom-selection';
import { createPosition, normalizeRanges, resolvePosition, sourcePageAt, sourcePagesOf } from './locator';
import type { OpenBook } from './open-book';
import { FactsContext, SourceContext } from './book-context';
import type { PageSource } from './book-context';
import type { BlockHighlight } from './inline-text';
import { PageContent } from './page-content';
import { PagedView } from './paged-view';
import type { TurnHandle } from './paged-view';
import { firstTextOffset, pageAt } from './paginate';
import { CoverageNotes, HighlightList } from './panel-content';
import { Panel, TextSettings } from './reader-controls';
import { useBookLayout, useForcedColors, useMessage, usePrefersReducedMotion, useStageSize } from './reader-hooks';
import { ScrollView } from './scroll-view';
import type { Place, ScrollHandle } from './scroll-view';
import { SelectionMenu } from './selection-menu';
import { placeHighlights } from './highlights';
import type { Highlight, PlacedHighlight } from './highlights';
import { canShowTwoPages, typography } from './settings';
import type { ReaderSettings } from './settings';
import { useSelection } from './use-selection';

type PanelName = 'chapters' | 'text' | 'highlights' | 'about';

const sameRanges = (a: readonly TextRange[], b: readonly TextRange[]) => JSON.stringify(a) === JSON.stringify(b);

export const Reader = memo(function Reader({
  book, title, isActive, isStored, advice, settings, onSettings, jumps: outerJumps, position, onPosition, highlights, onHighlight, onRemove, onOriginal,
}: {
  book: OpenBook;
  title: string;
  /** False while the original pages are shown instead. */
  isActive: boolean;
  isStored: boolean;
  /** From the longest text known, which can be a newer one than this. */
  advice: BookText['advice'];
  settings: ReaderSettings;
  onSettings: (settings: ReaderSettings) => void;
  /** Changes when `position` was set from outside, so that the text has to move there. */
  jumps: number;
  position: Locator | null;
  onPosition: (position: Locator) => void;
  highlights: readonly Highlight[];
  /** Both resolve to null once it is stored, or to what went wrong. */
  onHighlight: (locator: Locator) => Promise<string | null>;
  onRemove: (id: string) => Promise<string | null>;
  onOriginal: (pageIndex: number, isLarge: boolean) => void;
}) {
  const { document: text, pdf, facts, chapters, soFar } = book;
  const { blocks } = text;
  const stage = useRef<HTMLDivElement>(null);
  const measureHost = useRef<HTMLDivElement>(null);
  const turns = useRef<TurnHandle>(null);
  const scrolling = useRef<ScrollHandle>(null);
  const panelButtons = useRef<Partial<Record<PanelName, HTMLButtonElement | null>>>({});

  const [panel, setPanel] = useState<PanelName | null>(null);
  const [message, setMessage] = useMessage();
  const [scrollShare, setScrollShare] = useState<number | null>(null);
  const [jumps, setJumps] = useState(0);

  const { size: stageSize, isShown } = useStageSize(stage);
  const prefersReducedMotion = usePrefersReducedMotion();
  const hasForcedColors = useForcedColors();
  const { menu, menuElement, isKeyboardMode, clear, onKey, openHighlight } = useSelection(text, stage);

  const placed = useMemo(() => placeHighlights(text, highlights), [text, highlights]);
  const highlightsByBlock = useMemo(() => {
    const map = new Map<string, BlockHighlight[]>();
    for (const { id, ranges } of placed) {
      for (const range of ranges ?? []) {
        map.set(range.blockId, [...map.get(range.blockId) ?? [], { id, range }]);
      }
    }
    return map;
  }, [placed]);
  const notes = useMemo(() => coverageNotes(text), [text]);
  const warningCount = notes.filter(({ kind }) => kind === 'warning').length;
  const source = useMemo<PageSource>(
    () => ({ pdf, viewOriginal: onOriginal }), [pdf, onOriginal],
  );
  const indexById = useMemo(() => new Map(blocks.map(({ id }, index) => [id, index])), [blocks]);

  const found = useMemo(() => position && resolvePosition(text, position), [position, text]);
  const place = useMemo<Place>(() => {
    const blockIndex = found ? indexById.get(found.range.blockId) : undefined;
    return found && blockIndex !== undefined ? { blockIndex, offset: found.range.start } : { blockIndex: 0, offset: 0 };
  }, [found, indexById]);

  const { layout, state: layoutState } = useBookLayout(book, measureHost, stageSize, isShown, settings, place);

  // A quoted place that is gone is worth a word. One that only names a page was never exact, and one on a
  // page that is not ready yet is not gone.
  const isLater = soFar !== null && (position?.source[0]?.pageIndex ?? 0) >= soFar.pages;
  const isLost = useRef(position !== null && position.quote.exact !== '' && !found?.isExact && !isLater);
  useEffect(() => {
    if (!isLost.current) return;
    isLost.current = false;
    setMessage({ text: 'Your exact place was not found in this version of the text. This is the nearest one.', kind: 'problem' });
  }, [setMessage]);

  const isPartial = layout?.isPartial === true;
  const isScroll = layout?.geometry.mode === 'scroll';
  const pagesPerSpread = layout?.geometry.pagesPerSpread ?? 1;
  const pageCount = layout?.pages.length ?? 0;
  const currentPage = layout ? pageAt(layout.pages, place.blockIndex, place.offset) : 0;
  const spread = Math.floor(currentPage / pagesPerSpread);
  const spreadCount = Math.ceil(pageCount / pagesPerSpread);
  const placeBlock = blocks[place.blockIndex];
  const pdfPage = placeBlock ? sourcePageAt(placeBlock, place.offset) : null;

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

  function focusStage() {
    stage.current?.focus({ preventScroll: true });
  }

  // The browser drops the focus to the page when its element goes away, for example a link on
  // a page that was laid out again. Then the arrow keys would stop turning pages.
  const lastFocused = useRef<Element | null>(null);
  useEffect(() => {
    if (document.activeElement !== document.body || !lastFocused.current || lastFocused.current.isConnected) return;
    lastFocused.current = null;
    focusStage();
  });

  function go(direction: 1 | -1) {
    if (menu) clear();
    if (isScroll) scrolling.current?.scrollByScreen(direction);
    else turns.current?.turn(direction);
  }

  function goToEnd(end: 'first' | 'last') {
    if (isScroll) scrolling.current?.scrollToEnd(end);
    else land(end === 'first' ? 0 : spreadCount - 1);
  }

  function closePanel() {
    if (!panel) return;
    const button = panelButtons.current[panel];
    setPanel(null);
    button?.focus();
  }

  function onEscape() {
    if (menu || isKeyboardMode) {
      clear();
      focusStage();
    } else if (!turns.current?.cancel()) {
      closePanel();
    }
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

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey) return;
    const target = event.target as HTMLElement;
    const isOnStage = target === stage.current;
    if (event.key === 'Escape') {
      onEscape();
      event.preventDefault();
      return;
    }
    if (isOnStage && onKey(event)) {
      event.preventDefault();
      return;
    }
    // A page must never turn under a selection, and radio buttons need the arrow keys.
    const isSelecting = menu !== null || event.shiftKey || window.getSelection()?.isCollapsed === false;
    if (isSelecting || target.closest('input, .reflow-menu')) return;
    if (onMoveKey(event.key, isOnStage)) event.preventDefault();
  }

  const isSaving = useRef(false);

  async function addHighlight(locator: Locator) {
    if (isSaving.current) return;
    if (placed.some(({ ranges }) => ranges && sameRanges(ranges, locator.ranges))) {
      setMessage({ text: 'This text is already highlighted.', kind: 'brief' });
    } else {
      isSaving.current = true;
      const problem = await onHighlight(locator);
      isSaving.current = false;
      // The selection stays, so that the reader can try again.
      if (problem) return setMessage({ text: problem, kind: 'problem' });
      setMessage({ text: 'Highlighted.', kind: 'quiet' });
    }
    clear();
    focusStage();
  }

  async function removeHighlight(id: string) {
    const problem = await onRemove(id);
    setMessage(problem ? { text: problem, kind: 'problem' } : { text: 'Highlight removed.', kind: 'quiet' });
  }

  async function copy(ranges: readonly TextRange[]) {
    try {
      await navigator.clipboard.writeText(copiedText(text, ranges));
      setMessage({ text: 'Copied.', kind: 'brief' });
      clear();
      focusStage();
    } catch {
      setMessage({ text: 'The browser blocked copying. Use its own copy command instead.', kind: 'problem' });
    }
  }

  // Lines that continue on the next page would otherwise be copied as separate paragraphs.
  function onCopy(event: ClipboardEvent<HTMLDivElement>) {
    const selection = window.getSelection();
    if (!stage.current || !selection || selection.isCollapsed) return;
    const ranges = normalizeRanges(text, rangesFromDom(stage.current, selection.getRangeAt(0)));
    if (!ranges) return;
    event.clipboardData.setData('text/plain', copiedText(text, ranges));
    event.preventDefault();
  }

  function goToHighlight({ ranges, pageIndex }: PlacedHighlight) {
    const first = ranges?.[0];
    if (!ranges && pageIndex !== null) onOriginal(pageIndex, false);
    if (first) jumpTo(first.blockId, first.start);
  }

  function jumpTo(blockId: string, offset: number) {
    const blockIndex = indexById.get(blockId);
    if (blockIndex === undefined) return;
    moveTo({ blockIndex, offset });
    setJumps((count) => count + 1);
    setPanel(null);
    focusStage();
  }

  const firstShown = spread * pagesPerSpread + 1;
  const lastShown = Math.min(pageCount, (spread + 1) * pagesPerSpread);
  const end = soFar ? ' so far' : '';
  const pageStatus = `${firstShown === lastShown ? `Page ${firstShown}` : `Pages ${firstShown}–${lastShown}`} of ${pageCount}${end}`;
  const shownPages = isScroll
    ? null : sourcePagesOf(blocks, layout?.pages.slice(firstShown - 1, lastShown).flatMap(({ fragments }) => fragments) ?? []);
  const pdfPages = shownPages ?? (pdfPage === null ? [] : [pdfPage]);
  const share = isScroll
    ? scrollShare ?? place.blockIndex / Math.max(1, blocks.length - 1)
    : isPartial ? place.blockIndex / blocks.length : lastShown / Math.max(1, pageCount);
  const isAtStart = !layout || (isScroll ? share <= 0 : spread === 0);
  const isAtEnd = !layout || (isScroll ? share >= 1 : spread >= spreadCount - 1);

  const panelButton = (name: PanelName, label: string) => (
    <button
      type="button" aria-expanded={panel === name}
      ref={(element) => { panelButtons.current[name] = element; }}
      onClick={() => setPanel((open) => (open === name ? null : name))}
    >
      {label}
    </button>
  );

  return (
    <div
      className="reflow-reader" data-tone={settings.tone}
      onKeyDown={onKeyDown} onFocus={(event) => { lastFocused.current = event.target; }}
    >
      <header className="reflow-bar">
        <h3 title={title}>{title}</h3>
        <div className="reflow-buttons">
          {chapters.length > 0 && panelButton('chapters', 'Chapters')}
          {panelButton('text', 'Text')}
          {panelButton('highlights', placed.length > 0 ? `Highlights (${placed.length})` : 'Highlights')}
          {panelButton('about', warningCount > 0 ? `Check text (${warningCount})` : 'About')}
          <button type="button" aria-label="View original page" onClick={() => onOriginal(pdfPage ?? 0, false)}>Original</button>
        </div>
      </header>

      {panel === 'chapters' && (
        <Panel title="Chapters" onClose={closePanel}>
          <ChapterList chapters={chapters} soFar={soFar} onGoTo={(id) => jumpTo(id, 0)} />
        </Panel>
      )}
      {panel === 'text' && (
        <Panel title="Text and layout" onClose={closePanel}>
          <TextSettings
            settings={settings} onChange={onSettings} prefersReducedMotion={prefersReducedMotion}
            hasForcedColors={hasForcedColors} roomForTwo={canShowTwoPages(stageSize?.width ?? 0, settings.size)}
          />
        </Panel>
      )}
      {panel === 'highlights' && (
        <Panel title="Highlights" onClose={closePanel}>
          <HighlightList highlights={placed} soFar={soFar} isStored={isStored} onGoTo={goToHighlight} onRemove={(id) => { void removeHighlight(id); }} />
        </Panel>
      )}
      {panel === 'about' && (
        <Panel title="About this text" onClose={closePanel}>
          <CoverageNotes notes={notes} summary={plainSummary(text, soFar !== null)} soFar={soFar} advice={advice} />
        </Panel>
      )}

      <div
        ref={stage} className="reflow-stage" data-view-focus={isActive || undefined} tabIndex={0} role="group"
        aria-label="Book text" aria-describedby="reflow-keys"
        style={layout ? typography(layout.settings, layout.geometry) as CSSProperties : undefined}
        onCopy={onCopy} onPointerDown={() => setPanel(null)}
      >
        <FactsContext value={facts}>
          <SourceContext value={source}>
            {layout && pageCount > 0 && (isScroll ? (
              <ScrollView
                key={`${layout.id}:${jumps}:${outerJumps}`} ref={scrolling} layout={layout} place={place} renderPage={renderPage}
                onPlace={(next, nextShare) => { moveTo(next); setScrollShare(nextShare); }}
              />
            ) : (
              <PagedView
                key={layout.id} ref={turns} layout={layout} spread={spread} renderPage={renderPage}
                animate={settings.animate && !prefersReducedMotion} onLand={land}
              />
            ))}
          </SourceContext>
        </FactsContext>
        {layout && pageCount === 0 && (
          <p className="reflow-empty">No text was found in this PDF. Use “Original” to see its pages.</p>
        )}
        {layoutState === 'error' && (
          <p className="reflow-empty" role="alert">The pages could not be laid out. Try another text size.</p>
        )}
      </div>

      {menu && (
        <SelectionMenu
          ref={menuElement} menu={menu} stage={stage}
          onHighlight={(locator) => { void addHighlight(locator); }}
          onCopy={(ranges) => { void copy(ranges); }}
          onRemove={(id) => { void removeHighlight(id); clear(); focusStage(); }}
          rangesOf={(id) => placed.find((highlight) => highlight.id === id)?.ranges ?? []}
        />
      )}

      <footer className="reflow-footer">
        <ActionButton disabled={isAtStart} onClick={() => go(-1)}>
          <span aria-hidden="true">←</span> {isScroll ? 'Back' : 'Previous'}
        </ActionButton>
        <div className="reflow-progress">
          <p role="status">
            {!layout || isPartial || layoutState === 'slow' ? 'Laying out pages…' : (
              <>
                {isScroll ? `${Math.round(share * 100)}% of the text${end}` : pageStatus}
                {pdfPages.length > 0 && <span className="reflow-pdf-page"><span> · </span>PDF {formatPages(pdfPages)}</span>}
              </>
            )}
          </p>
          <span className="reflow-track" aria-hidden="true"><span style={{ inlineSize: `${share * 100}%` }} /></span>
        </div>
        <ActionButton disabled={isAtEnd} onClick={() => go(1)}>
          {isScroll ? 'Forward' : 'Next'} <span aria-hidden="true">→</span>
        </ActionButton>
      </footer>
      <p id="reflow-keys" className="reflow-keys" data-active={isKeyboardMode || undefined}>
        {isKeyboardMode
          ? 'Arrow keys choose a word. Hold Shift to select more. Enter opens the menu, Escape stops.'
          : `Arrow keys ${isScroll ? 'move through the text' : 'turn pages'}. Enter starts selecting text.`}
      </p>
      <div className="reflow-toast" data-kind={message?.kind ?? 'quiet'}>
        <p role="status" className="reflow-message">{message?.text}</p>
        {message?.kind === 'problem' && (
          <button type="button" className="reflow-link" onClick={() => { setMessage(null); focusStage(); }}>Dismiss</button>
        )}
      </div>
      <div ref={measureHost} className="reflow-measure-host" aria-hidden="true" />
    </div>
  );
});
