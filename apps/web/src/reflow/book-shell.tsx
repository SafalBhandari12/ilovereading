import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { useCorrections } from '../corrections/use-corrections';
import type { Locator } from '../document/model';
import { OriginalView } from '../original/original-view';
import { useReadingSession } from '../progress/use-reading-session';
import { SceneBackdrop, useSceneSound, useStillness } from '../scenes';
import { sceneFileStore } from '../storage/scene-files';
import { AdviceStrip } from './advice-strip';
import type { BookFile } from './book-file';
import { bookTexts } from './book-texts';
import { coverageNotes } from './coverage-notes';
import { highlightsOnPages, placeHighlights } from './highlights';
import type { BookLayout } from './layout-document';
import { createPosition, pageLocator } from './locator';
import type { OpenBook } from './open-book';
import { customColours, isDarkPaper } from './paper-colours';
import { PreparationStrip } from './preparation-strip';
import { Reader } from './reader';
import type { ReaderHandle, ShownText } from './reader';
import { ReaderFrame } from './reader-frame';
import { useForcedColors, useMedia, usePrefersReducedMotion } from './reader-hooks';
import type { ReaderMessage, StageSize } from './reader-hooks';
import { ReaderToast } from './reader-toast';
import { ReaderNotices } from './reader-notices';
import type { Notice } from './reader-notices';
import { PanelBody } from './reader-panel-body';
import { PanelFrame } from './reader-panel-frame';
import { isTool, panelTitle } from './reader-panels';
import type { OpenPanel } from './reader-panels';
import type { useScene } from './reader-scene';
import { readerTexts as texts } from './reader-texts';
import { ReaderToolbar } from './reader-toolbar';
import type { PanelName, Tool, ToolName } from './reader-toolbar';
import { SelectionMenu } from './selection-menu';
import { canShowTwoPages } from './settings';
import type { SettingsControl } from './settings-store';
import { closeTurnSound } from './turn-sound';
import type { useAnnotations } from './use-annotations';
import type { useBookText } from './use-book-text';
import { useBookmark } from './use-bookmark';
import { useChapters } from './use-chapters';
import { useControls } from './use-controls';
import { useFullscreen } from './use-fullscreen';
import { useMarkActions } from './use-mark-actions';
import { useMatchMarks } from './use-match-marks';
import { useOriginalMenu } from './use-original-menu';
import type { usePosition } from './use-position';
import type { useReadingMode } from './use-reading-mode';

/** Below this width a panel lies over the lower part of the book. The same number is in reader.css. */
const narrow = '(max-width: 43.7rem)';
/** A phone on its side, or a page that is zoomed in a lot. Bars that stay would leave a few lines of text. */
const low = '(max-height: 26rem)';
const nothingShown: ShownText = { pdfPages: [], bookmarkIds: [] };

/** An open book in the whole window: its bars, its pages and one panel. */
export function BookShell({
  file, title, pdf, pdfProblem, book, isCurrent, textState, mode: view, reading, marks, corrections, settings: control, scene: sceneState,
  message, say, onClose,
}: {
  file: BookFile;
  title: string;
  pdf: PDFDocumentProxy;
  pdfProblem: string | null;
  book: OpenBook | null;
  isCurrent: boolean;
  textState: ReturnType<typeof useBookText>;
  mode: ReturnType<typeof useReadingMode>;
  reading: ReturnType<typeof usePosition>;
  marks: ReturnType<typeof useAnnotations>;
  corrections: ReturnType<typeof useCorrections>;
  settings: SettingsControl;
  scene: ReturnType<typeof useScene>;
  message: ReaderMessage | null;
  say: (message: ReaderMessage | null) => void;
  onClose: () => void;
}) {
  const { mode, original, canRead, advice } = view;
  const { text, textVersion, newer, status, preparation, stop, start, showNewer } = textState;
  const { settings } = control;
  const { scene } = sceneState;
  const { annotations, strict } = marks;
  const isText = mode === 'text';

  const root = useRef<HTMLDivElement>(null);
  const reader = useRef<ReaderHandle>(null);
  const buttons = useRef<Partial<Record<PanelName, HTMLButtonElement | null>>>({});
  const [panel, setPanel] = useState<OpenPanel | null>(null);
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(new Set());
  const [shownText, setShownText] = useState(nothingShown);
  const [shownPages, setShownPages] = useState<readonly number[]>([]);
  const [laidOut, setLaidOut] = useState<{ layout: BookLayout; stage: StageSize } | null>(null);

  const onLayout = useCallback((layout: BookLayout, stage: StageSize) => setLaidOut({ layout, stage }), []);
  const onPlaceLost = useCallback(() => say({ text: texts.placeLost, kind: 'problem' }), [say]);

  const isNarrow = useMedia(narrow);
  const isLow = useMedia(low);
  const prefersReducedMotion = usePrefersReducedMotion();
  const hasForcedColors = useForcedColors();
  const fullscreen = useFullscreen();
  const isFull = fullscreen.state !== 'off';
  const [hasPreviews, setHasPreviews] = useState(false);
  const isAuto = settings.controls === 'auto' || isFull || isLow;
  const controls = useControls(root, { isAuto, isHeld: panel !== null || hasPreviews });
  // Original pages have no margin that bars could lie on. Beside something that keeps the bars they get the room between them.
  const isOver = isAuto && (isText || !(hasPreviews || (panel !== null && !isNarrow)));

  // Scene

  const sound = useSceneSound(scene, sceneFileStore);
  const stillness = useStillness();
  const { stop: stopSound } = sound;
  useEffect(() => {
    if (isCurrent) return;
    stopSound();
    closeTurnSound();
  }, [isCurrent, stopSound]);
  useEffect(() => closeTurnSound, []);
  const hasScene = scene.mix.picture !== 'none' && !hasForcedColors;
  const isDark = settings.tone === 'dark' || (settings.tone === 'custom' && isDarkPaper(settings.customPaper));
  const backdrop = useMemo(() => (
    hasScene ? <SceneBackdrop state={scene} store={sceneFileStore} still={scene.still || stillness !== null} dark={isDark} /> : null
  ), [hasScene, scene, stillness, isDark]);

  // Focus and panels

  const focusBook = useCallback(() => {
    root.current?.querySelector<HTMLElement>('[data-view-focus]')?.focus({ preventScroll: true });
  }, []);
  const hasOpened = useRef(false);
  useEffect(() => {
    if (!isCurrent) return;
    // The arrow keys should turn pages at once, unless the reader has moved on to something else.
    // A longer text comes with a new stage, and the focus was in the old one.
    const active = document.activeElement;
    if (!hasOpened.current || active === document.body || root.current?.contains(active)) focusBook();
    hasOpened.current = true;
  }, [isCurrent, mode, textVersion, focusBook]);

  const closePanel = useCallback(() => {
    setPanel((open) => {
      const button = open && isTool(open) ? buttons.current[open.name] : null;
      window.setTimeout(() => (button ? button.focus() : focusBook()), 0);
      return null;
    });
  }, [focusBook]);
  const toggleTool = (name: ToolName) => {
    if (panel?.name === name) closePanel();
    else setPanel({ name });
  };
  const onTap = useCallback(() => {
    if (panel && isNarrow) setPanel(null);
    else if (isAuto) controls.toggle();
  }, [panel, isNarrow, isAuto, controls.toggle]);
  /** On a phone the panel lies over the place it leads to. */
  const goTo = useCallback((locator: Locator, isMatch = false) => {
    if (isNarrow) {
      setPanel(null);
      window.setTimeout(focusBook, 0);
    }
    view.goTo(locator, isMatch);
  }, [isNarrow, focusBook, view.goTo]);

  useMatchMarks({ marks: original.marks, isSearching: panel?.name === 'search', shownPages, onClear: view.clearMarks });

  // Marks

  const document_ = book?.document ?? null;
  const placed = useMemo(() => (document_ ? placeHighlights(document_, annotations) : []), [document_, annotations]);
  const { actionsFor, run, removeMarks } = useMarkActions({
    document: document_, canCorrect: file.id !== null && isText, marks, placed, onPanel: setPanel, say, focusBook,
  });
  const pageHighlights = useMemo(() => highlightsOnPages(annotations), [annotations]);
  const pageText = useMemo(() => (pageIndex: number) => file.page(pageIndex), [file, text, preparation.phase]);

  const originalMenu = useOriginalMenu({ mode, focusBook });
  const originalActions = originalMenu.open && actionsFor(originalMenu.open, originalMenu.close);

  const bookmark = useBookmark({
    document: document_, isText, position: reading.position, pageIndex: original.pageIndex, annotations, shownIds: shownText.bookmarkIds, marks, run, removeMarks,
  });

  // Chapters and reading time

  const { chapters, entries, current: currentChapter } = useChapters({
    text, document: document_, layout: laidOut?.layout ?? null, isText, position: reading.position, pageIndex: original.pageIndex,
  });
  const goToChapter = (id: string) => {
    const chapter = chapters.find((candidate) => candidate.id === id);
    const locator = chapter && document_ && createPosition(document_, chapter.startBlockId, 0);
    if (chapter) goTo(locator ?? pageLocator(chapter.pageIndex));
  };
  const { problem: timeProblem } = useReadingSession({
    bookId: file.id, isShown: isCurrent, pages: isText ? shownText.pdfPages : shownPages, pageCount: pdf.numPages,
    // The statistics keep them, so half of them would be wrong.
    ...(text?.soFar == null ? { chapters } : {}),
  });

  // Notices

  const notes = useMemo(() => (document_ ? coverageNotes(document_) : []), [document_]);
  const warningCount = notes.filter(({ kind }) => kind === 'warning').length + corrections.unplaced.length + corrections.unfinished.length;
  const failedPages = status?.failedPages ?? 0;
  const strip = !pdfProblem && (
    <PreparationStrip
      preparation={preparation} hasText={text !== null} newer={newer}
      isOriginal={!isText} failedPages={failedPages} soFar={text?.soFar ?? null} onStop={stop} onStart={start}
      onShowNewer={() => {
        showNewer();
        if (!isText && canRead) view.showText(true);
      }}
    />
  );
  // Over the text only what the reader can act on. The rest is in the panel about the text.
  const asks = newer !== null && newer.soFar === null ? 'newer'
    : preparation.phase === 'failed' || preparation.phase === 'stopped' ? preparation.phase : preparation.phase === 'done' && failedPages > 0 ? `pages-${failedPages}` : null;
  const isAsking = isText && asks !== null && !dismissed.has(asks) && panel?.name !== 'about';
  const dismiss = useCallback((id: string) => setDismissed((all) => new Set([...all, id])), []);
  const keepText = () => {
    view.keepText();
    focusBook();
  };

  const problems = [pdfProblem, marks.problem, reading.problem, control.problem, sceneState.problem, corrections.problem, timeProblem];
  const notices: Notice[] = [
    ...problems.flatMap((problem) => (problem ? [{ id: problem, body: <p>{problem}</p>, isProblem: true, canDismiss: problem !== pdfProblem }] : [])),
    ...(file.id === null ? [{ id: 'unstored', body: <p>{texts.notStored}</p> }] : []),
    ...(advice ? [{
      id: 'advice', canDismiss: false,
      body: isText ? <AdviceStrip text={advice.text} onOriginal={() => view.showOriginalHere(view.readPage)} onKeep={keepText} />
        : <p>{advice.text} {bookTexts.originalFirst}</p>,
    }] : []),
  ].filter(({ id }) => !dismissed.has(id));

  // Bars

  const tools: Tool[] = [
    { name: 'contents', label: texts.contents, short: texts.contents },
    { name: 'search', label: texts.search, short: texts.search },
    { name: 'notes', label: annotations.length > 0 ? texts.notesCount(annotations.length) : texts.notes, short: texts.notes },
    ...(isText ? [{ name: 'appearance', label: texts.appearance, short: texts.appearance } as const] : []),
    { name: 'scene', label: texts.scene, short: texts.scene },
    ...(isText ? [{
      name: 'about', label: warningCount > 0 ? texts.checkText(warningCount) : texts.about, short: texts.aboutShort, hasNews: warningCount > 0,
    } as const] : []),
  ];
  const isPanelOffered = panel === null || !isTool(panel) || tools.some(({ name }) => name === panel.name);
  useEffect(() => { if (!isPanelOffered) setPanel(null); }, [isPanelOffered]);

  async function toggleFullscreen() {
    if (isFull) {
      fullscreen.leave();
      return;
    }
    if (await fullscreen.enter() === 'window') say({ text: texts.noFullscreen, kind: 'brief' });
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    // The focus leaves a hidden book only with the next frame, and keys pressed until then are not for it.
    if (!isCurrent || event.defaultPrevented || event.altKey) return;
    const isInPanel = (event.target as Element).closest('.reader-panel') !== null;
    if (event.ctrlKey || event.metaKey) {
      // The browser's own search only sees the pages that are drawn. Asked twice, it still comes.
      if (event.key.toLowerCase() !== 'f' || event.shiftKey || panel?.name === 'search') return;
      setPanel({ name: 'search' });
    } else if (event.key === 'Escape') {
      if (!isInPanel && isText && reader.current?.onKey(event)) return event.preventDefault();
      if (originalMenu.open) originalMenu.close();
      else if (panel) closePanel();
      else if (fullscreen.state === 'window') fullscreen.leave();
      else return;
    } else if (isInPanel || !isText || !reader.current?.onKey(event)) {
      return;
    }
    event.preventDefault();
  }

  const held = panel && !isTool(panel) ? panel.locator.ranges : null;

  const colours = settings.tone === 'custom' ? customColours(settings.customPaper, settings.customInk) as CSSProperties : undefined;
  return (
    <ReaderFrame
      ref={root} tone={settings.tone === 'custom' ? (isDark ? 'dark' : 'light') : settings.tone} style={colours} onKeyDown={onKeyDown}
      data-controls={isOver ? 'auto' : 'always'} data-bare={controls.isShown ? undefined : true} data-panel={panel ? true : undefined}
      data-mode={mode ?? undefined}
    >
      <ReaderToolbar
        title={title} onBack={onClose} mode={mode} isTextReady={text !== null && (isText || canRead)}
        onMode={(next) => {
          if (next === mode) focusBook();
          else if (next === 'text') view.showText(true);
          else view.showOriginalHere(shownText.pdfPages[0] ?? 0);
        }}
        tools={tools} panel={panel?.name ?? null} onPanel={toggleTool} buttons={buttons}
        bookmark={bookmark}
        fullscreen={{ isOn: isFull, onToggle: () => { void toggleFullscreen(); } }}
      />

      {panel && isPanelOffered && (
        <PanelFrame key={panel.name} name={panel.name} title={panelTitle(panel)} onClose={closePanel}>
          <PanelBody
            open={panel} file={file} title={title} text={text} document={document_} isWaiting={text === null && preparation.phase !== 'failed'}
            chapters={chapters} entries={entries} currentChapterId={currentChapter?.id ?? null} onChapter={goToChapter} onGoTo={goTo}
            annotations={annotations} placed={placed} advice={view.latestAdvice} strict={strict} corrections={corrections} notes={notes} progress={strip}
            settings={control} prefersReducedMotion={prefersReducedMotion} hasForcedColors={hasForcedColors}
            roomForTwo={!laidOut || canShowTwoPages(laidOut.stage.width, settings.size)}
            scene={{ state: scene, onChange: sceneState.setScene, sound, stillness, isOriginal: !isText }} say={say} onPanel={setPanel} onClose={closePanel}
          />
        </PanelFrame>
      )}

      <p role="status" className="reflow-hidden">{isText ? advice?.text : ''}</p>
      <ReaderNotices notices={notices} isOverText={isText} onDismiss={(id) => { dismiss(id); window.setTimeout(focusBook, 0); }}>
        {isText && panel?.name !== 'about' && (
          <div className="reader-asks" data-asking={isAsking || undefined}>
            {strip}
            {isAsking && <button type="button" className="reflow-link" onClick={() => { dismiss(asks); window.setTimeout(focusBook, 0); }}>{texts.dismiss}</button>}
          </div>
        )}
      </ReaderNotices>
      {!isText && !pdfProblem && (
        <div className="reader-preparation">
          {strip}
          {canRead && (
            <button type="button" className="primary" onClick={() => view.showText(true)}>{advice ? texts.readAnyway : texts.readAsBook}</button>
          )}
          {!canRead && text?.soFar && <p>{bookTexts.notYet(original.pageIndex, text.soFar)}</p>}
        </div>
      )}

      {book && (
        <Reader
          key={textVersion} ref={reader} book={book} isActive={isText} settings={settings} hasScene={hasScene} backdrop={backdrop}
          jumps={view.jumps} position={view.textPosition} onPosition={view.onPosition} marks={placed} chapters={chapters}
          found={view.found} held={held} before={view.before} endTurn={view.endTurn} onLeave={view.leave} onReturn={view.goBack}
          onShown={setShownText} onLayout={onLayout} onTap={onTap} onOriginal={view.showOriginal}
          onPlaceLost={onPlaceLost} menuFor={actionsFor}
        />
      )}
      {!isText && !pdfProblem && (
        <div className="reader-original">
          <OriginalView
            pdf={pdf} pageIndex={original.pageIndex} startsLarge={original.isLarge} place={original.place} marks={original.marks}
            highlights={pageHighlights} document={document_} pageText={pageText}
            onPage={view.onPage} onStarted={view.onStarted} onPagesShown={setShownPages}
            onSelection={originalMenu.onSelection} onSelectionEnd={originalMenu.onSelectionEnd} onHighlight={originalMenu.onHighlight}
            settings={control.original} onSettings={control.onOriginal} onTap={onTap} onPreviews={setHasPreviews}
          />
        </div>
      )}
      {originalMenu.open && originalActions && <SelectionMenu ref={originalMenu.element} place={originalMenu.open.place} actions={originalActions} />}

      <ReaderToast message={message} onEnd={() => say(null)} onDismiss={() => { say(null); focusBook(); }} />
    </ReaderFrame>
  );
}
