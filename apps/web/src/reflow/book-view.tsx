import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Locator } from '../document/model';
import { displayName } from '../file-name';
import { onRemoteChange } from '../storage/changes';
import type { ReadingMode } from '../storage/reading';
import type { BookFile } from './book-file';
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
  const { text, textVersion, newer, status, preparation, stop, start, showNewer } = useBookText(file, pdf, password, retriesFirst);
  const { position, problem: placeProblem, move } = usePosition(file);
  const { annotations, problem: annotationProblem, add, remove } = useAnnotations(file);
  const container = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<ReadingMode | null>(null);
  const [original, setOriginal] = useState({ pageIndex: 0, isLarge: false });
  const [jumps, setJumps] = useState(0);
  const [isDeleted, setIsDeleted] = useState(false);
  const textPlace = useRef<TextPlace | null>(null);
  const hasStarted = useRef(false);
  const shownSince = useRef(0);
  const title = displayName(file.name.replace(/\.pdf$/i, ''));

  // Another tab can delete the book, or repair its file, which makes this open one useless.
  useEffect(() => onRemoteChange(({ kind }) => {
    if (kind !== 'library') return;
    file.state().then((state) => {
      if (state === 'deleted') setIsDeleted(true);
      if (state === 'replaced') onReplaced();
    }, () => undefined);
  }), [file, onReplaced]);

  // What is shown first depends on what is stored: the text when there is one, unless the original was being read.
  useEffect(() => {
    if (mode || !pdf || !status || position === undefined) return;
    const pageIndex = Math.min(position?.locator.source[0]?.pageIndex ?? 0, pdf.numPages - 1);
    const wasOriginal = position?.mode === 'original';
    setOriginal({ pageIndex, isLarge: false });
    if (status.isReadable && !wasOriginal) {
      setMode('text');
      return;
    }
    textPlace.current = wasOriginal ? null : { locator: position?.locator ?? null, pageIndex };
    hasStarted.current = wasOriginal;
    shownSince.current = performance.now();
    setMode('original');
  }, [mode, pdf, status, position]);

  const showText = useCallback(() => {
    const place = textPlace.current;
    if (place?.pageIndex !== original.pageIndex) {
      move('text', pageLocator(original.pageIndex));
      setJumps((count) => count + 1);
    } else {
      move('text', place.locator ?? pageLocator(original.pageIndex));
    }
    setMode('text');
  }, [move, original.pageIndex]);

  const showOriginal = useCallback((pageIndex: number, isLarge: boolean) => {
    textPlace.current = { locator: position?.locator ?? null, pageIndex };
    hasStarted.current = true;
    setOriginal({ pageIndex, isLarge });
    move('original', pageLocator(pageIndex));
    setMode('original');
  }, [move, position]);

  const isTextReady = text !== null;
  useEffect(() => {
    if (!isTextReady || mode !== 'original' || hasStarted.current) return;
    hasStarted.current = true;
    if (performance.now() - shownSince.current < quickMs) showText();
  }, [isTextReady, mode, showText]);

  // Without a text the original pages are all there is.
  const hasFailed = preparation.phase === 'failed' && !isTextReady;
  useEffect(() => { if (hasFailed && pdf) setMode('original'); }, [hasFailed, pdf]);

  const isShown = mode === 'original' || (mode === 'text' && isTextReady);
  const hasOpened = useRef(false);
  useEffect(() => {
    if (!isShown || !container.current) return;
    if (!hasOpened.current) container.current.scrollIntoView({ block: 'start' });
    hasOpened.current = true;
    // The arrow keys should turn pages at once, unless the reader has moved on to something else.
    const active = document.activeElement;
    const view = container.current.closest('.reflow-view');
    if (active && (view?.contains(active) || active.contains(container.current))) {
      container.current.querySelector<HTMLElement>('[data-view-focus]')?.focus({ preventScroll: true });
    }
  }, [isShown, mode]);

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
      preparation={preparation} hasText={isTextReady} hasNewer={newer !== null} isOriginal={mode === 'original'}
      failedPages={status?.failedPages ?? 0} onStop={stop} onStart={start}
      onShowNewer={() => {
        showNewer();
        if (mode === 'original') showText();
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
      {mode === 'text' && strip}
      {book && (
        <div hidden={mode !== 'text'}>
          <Reader
            key={textVersion} book={book} title={title} isActive={mode === 'text'} isStored={file.id !== null}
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
          action={isTextReady && <button type="button" className="primary" onClick={showText}>Read as a book</button>}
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
