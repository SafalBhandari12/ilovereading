import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Locator } from '../document/model';
import { displayName } from '../file-name';
import { onRemoteChange } from '../storage/changes';
import type { ReadingMode } from '../storage/reading';
import { AdviceStrip } from './advice-strip';
import type { BookFile } from './book-file';
import { bookTexts } from './book-texts';
import { highlightsOnPages } from './highlights';
import { pageLocator } from './locator';
import { OriginalView } from './original-view';
import { PasswordForm } from './password-form';
import { PreparationStrip } from './preparation-strip';
import { Reader } from './reader';
import type { ReaderSettings } from './settings';
import { useAnnotations } from './use-annotations';
import { useBookPdf } from './use-book-pdf';
import { useBookText } from './use-book-text';
import { usePosition } from './use-position';
import { useQuietTakeOver } from './use-quiet-take-over';
import { useUntouched } from './use-untouched';

/** A text that is ready sooner replaces the original pages by itself, if nobody has touched them. */
const quickMs = 5000;

/** Where the text was left for the original pages, so that coming straight back changes nothing. */
type TextPlace = { locator: Locator | null; pageIndex: number };

/** One open book: its original pages at once, and its text as soon as that is ready. */
export function BookView({ file, settings, onSettings, retriesFirst, onClose, onReplaced }: {
  file: BookFile;
  settings: ReaderSettings;
  onSettings: (settings: ReaderSettings) => void;
  retriesFirst: boolean;
  onClose: () => void;
  /** Another tab repaired the stored file. */
  onReplaced: () => void;
}) {
  const { state: opened, password, unlock, freeMemory } = useBookPdf(file);
  const pdf = opened.phase === 'open' ? opened.pdf : null;
  const { text, textVersion, newer, status, preparation, stop, start, showNewer, reaches } = useBookText(file, pdf, password, retriesFirst);
  const { position, problem: placeProblem, move, show, isAdviceSeen, answerAdvice } = usePosition(file);
  const { annotations, problem: annotationProblem, add, remove } = useAnnotations(file);
  const container = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<ReadingMode | null>(null);
  /** `from` is the page that the reader came to from the text, which always has a way back. */
  const [original, setOriginal] = useState<{ pageIndex: number; isLarge: boolean; from?: number }>({ pageIndex: 0, isLarge: false });
  const [jumps, setJumps] = useState(0);
  const [isDeleted, setIsDeleted] = useState(false);
  const textPlace = useRef<TextPlace | null>(null);
  const hasStarted = useRef(false);
  const shownSince = useRef(0);
  /** The text came by itself. Nobody has asked for it. */
  const cameByItself = useRef(false);
  /** The reader left off in the text, so the text that comes back is what was asked for. */
  const hadTextPlace = useRef(false);
  const isUntouched = useUntouched(mode === 'text');
  const isTextReady = text !== null;
  // The longest text knows best, also while it waits to be shown. It can take back what a part said.
  const latestAdvice = (newer ?? text)?.advice ?? null;
  const advice = isAdviceSeen ? null : latestAdvice;
  const isAdvised = advice !== null;
  // Without a text the original pages are all there is.
  const hasFailed = preparation.phase === 'failed' && !isTextReady;
  const title = displayName(file.name.replace(/\.pdf$/i, ''));

  // Another tab can delete the book, or repair its file, which makes this open one useless.
  useEffect(() => onRemoteChange(({ kind }) => {
    if (kind !== 'library') return;
    file.state().then((state) => {
      if (state === 'deleted') setIsDeleted(true);
      if (state === 'replaced') onReplaced();
    }, () => undefined);
  }), [file, onReplaced]);

  // What is shown first depends on what is stored: the text when there is one, unless the original was
  // being read, or fits this book better and nobody has chosen yet.
  useEffect(() => {
    if (mode || !pdf || !status || position === undefined) return;
    const hasText = status.isReadable && !hasFailed;
    if (hasText && position === null && !isTextReady) return;
    const pageIndex = Math.min(position?.locator.source[0]?.pageIndex ?? 0, pdf.numPages - 1);
    const wasOriginal = position?.mode === 'original';
    hadTextPlace.current = position?.mode === 'text';
    setOriginal({ pageIndex, isLarge: false });
    if (hasText && !wasOriginal && !(position === null && isAdvised)) {
      cameByItself.current = position === null;
      setMode('text');
      return;
    }
    textPlace.current = wasOriginal ? null : { locator: position?.locator ?? null, pageIndex };
    hasStarted.current = wasOriginal;
    shownSince.current = performance.now();
    setMode('original');
  }, [mode, pdf, status, position, hasFailed, isTextReady, isAdvised]);

  const showText = useCallback((isAsked: boolean) => {
    const place = textPlace.current;
    const isSamePage = place?.pageIndex === original.pageIndex;
    if (isAsked && isAdvised) answerAdvice();
    // Only what the reader chose is stored, so that the next opening is free to begin as a first one.
    (isAsked ? move : show)('text', (isSamePage && place?.locator) || pageLocator(original.pageIndex));
    if (!isSamePage) setJumps((count) => count + 1);
    cameByItself.current = !isAsked && !hadTextPlace.current;
    setMode('text');
  }, [move, show, original.pageIndex, isAdvised, answerAdvice]);

  const showOriginal = useCallback((pageIndex: number, isLarge: boolean) => {
    textPlace.current = { locator: position?.locator ?? null, pageIndex };
    hasStarted.current = true;
    if (isAdvised) answerAdvice();
    setOriginal({ pageIndex, isLarge, from: pageIndex });
    move('original', pageLocator(pageIndex));
    setMode('original');
  }, [move, position, isAdvised, answerAdvice]);

  const readPage = position?.locator.source[0]?.pageIndex ?? 0;
  useQuietTakeOver({ text, newer, isReading: mode === 'text', isUntouched, pageIndex: readPage, showNewer });

  // In a long book the advice comes after its first pages were shown. Whoever reads them already is only told.
  useEffect(() => {
    if (!isAdvised || mode !== 'text' || !cameByItself.current || !isUntouched.current) return;
    textPlace.current = null;
    hasStarted.current = true;
    setOriginal({ pageIndex: readPage, isLarge: false });
    setMode('original');
  }, [isAdvised, mode, isUntouched, readPage]);

  function keepText() {
    answerAdvice();
    move('text', position?.locator ?? pageLocator(0));
    // The pressed button goes away.
    container.current?.querySelector<HTMLElement>('[data-view-focus]')?.focus({ preventScroll: true });
  }

  const canRead = reaches(original.pageIndex) || original.from === original.pageIndex;
  useEffect(() => {
    if (!canRead || mode !== 'original' || hasStarted.current) return;
    hasStarted.current = true;
    if (!isAdvised && performance.now() - shownSince.current < quickMs) showText(false);
  }, [canRead, isAdvised, mode, showText]);

  useEffect(() => { if (hasFailed && pdf) setMode('original'); }, [hasFailed, pdf]);

  const isShown = mode === 'original' || (mode === 'text' && isTextReady);
  const hasOpened = useRef(false);
  useEffect(() => {
    if (!isShown || !container.current) return;
    if (!hasOpened.current) container.current.scrollIntoView({ block: 'start' });
    hasOpened.current = true;
    // The arrow keys should turn pages at once, unless the reader has moved on to something else.
    // A longer text comes with a new stage, and the focus was in the old one.
    const active = document.activeElement;
    const view = container.current.closest('.reflow-view');
    if (active && (view?.contains(active) || active.contains(container.current))) {
      container.current.querySelector<HTMLElement>('[data-view-focus]')?.focus({ preventScroll: true });
    }
  }, [isShown, mode, textVersion]);

  const onPage = useCallback((pageIndex: number) => {
    setOriginal((previous) => ({ ...previous, pageIndex }));
    move('original', pageLocator(pageIndex));
    freeMemory();
  }, [move, freeMemory]);

  const onPosition = useCallback((locator: Locator) => {
    move('text', locator);
    freeMemory();
  }, [move, freeMemory]);

  const onStarted = useCallback(() => { hasStarted.current = true; }, []);
  const pageHighlights = useMemo(() => highlightsOnPages(annotations), [annotations]);
  const book = useMemo(() => (text && pdf ? { ...text, pdf } : null), [text, pdf]);

  if (isDeleted) return <Problem text={`${displayName(file.name)} was deleted in another tab.`} />;
  if (opened.phase === 'failed') return <Problem text={opened.message} />;
  if (opened.phase === 'locked') {
    return (
      <PasswordForm
        name={displayName(file.name)} isWrong={opened.isWrong} isStored={file.id !== null}
        onPassword={unlock} onCancel={onClose}
      />
    );
  }
  if (opened.phase === 'opening' || !pdf || !isShown) {
    return (
      <div className="controls reflow-opening">
        <p role="status">{pdf ? 'Arranging the text…' : 'Opening PDF…'}</p>
        <button type="button" onClick={onClose}>Cancel</button>
      </div>
    );
  }

  const problem = opened.problem ?? annotationProblem ?? placeProblem;
  const place = mode === 'text' ? position?.locator : textPlace.current?.locator;
  const strip = !opened.problem && (
    <PreparationStrip
      preparation={preparation} hasText={isTextReady} newer={newer} isOriginal={mode === 'original'}
      failedPages={status?.failedPages ?? 0} soFar={text?.soFar ?? null} onStop={stop} onStart={start}
      onShowNewer={() => {
        showNewer();
        if (mode === 'original' && canRead) showText(true);
      }}
    />
  );
  return (
    <div ref={container} className="reflow-container">
      {file.id === null && (
        <p className="reflow-strip" role="note">
          This book is not stored. Your place and your highlights are lost when you close or reload this tab.
        </p>
      )}
      {problem && <p className="reflow-strip" role="alert">{problem}</p>}
      {advice && mode === 'original' && <p className="reflow-strip" role="note">{advice.text} {bookTexts.originalFirst}</p>}
      <p role="status" className="reflow-hidden">{mode === 'text' ? advice?.text : ''}</p>
      {advice && mode === 'text' && <AdviceStrip text={advice.text} onOriginal={() => showOriginal(readPage, false)} onKeep={keepText} />}
      {mode === 'text' && strip}
      {book && (
        <div hidden={mode !== 'text'}>
          <Reader
            key={textVersion} book={book} title={title} isActive={mode === 'text'} isStored={file.id !== null} advice={latestAdvice}
            settings={settings} onSettings={onSettings} jumps={jumps}
            position={place ?? null} onPosition={onPosition}
            highlights={annotations} onHighlight={add} onRemove={remove} onOriginal={showOriginal}
          />
        </div>
      )}
      {mode === 'original' && !opened.problem && (
        <OriginalView
          pdf={pdf} title={title} pageIndex={original.pageIndex} startsLarge={original.isLarge}
          highlights={pageHighlights} notice={strip} onPage={onPage} onStarted={onStarted}
          action={canRead
            ? <button type="button" className="primary" onClick={() => showText(true)}>Read as a book</button>
            : text?.soFar && <p>{bookTexts.notYet(original.pageIndex, text.soFar)}</p>}
        />
      )}
    </div>
  );
}

function Problem({ text }: { text: string }) {
  const alert = useRef<HTMLParagraphElement>(null);
  // The Cancel button may have held the focus until this replaced it.
  useEffect(() => { if (document.activeElement === document.body) alert.current?.focus(); }, []);
  return <p ref={alert} role="alert" tabIndex={-1}>{text}</p>;
}
