import { useCallback, useEffect, useRef, useState } from 'react';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import type { Locator, ReflowDocument, TextRange } from '../document/model';
import { onPlaceWanted, takePlace } from '../go-to';
import type { WantedPlace } from '../go-to';
import type { OriginalMark, OriginalPlace } from '../original/types';
import type { ReadingMode } from '../storage/reading';
import type { TextStatus } from './book-file';
import { bookTexts } from './book-texts';
import type { BookText } from './build-text';
import { createPosition, pageLocator, resolveLocator, resolvePosition } from './locator';
import type { Found } from './reader';
import type { ReaderMessage } from './reader-hooks';
import { readerTexts as texts } from './reader-texts';
import type { usePosition } from './use-position';
import { usePressing, useUntouched } from './use-untouched';

/** A text that is ready sooner replaces the original pages by itself, if nobody has touched them. */
const quickMs = 5000;
/** Several jumps in a row are one search for a place, and the way back leads to where it began. */
const sameSearchMs = 5000;
const returnMs = 120_000;

/** Where the text was left for the original pages, so that coming straight back changes nothing. */
type TextPlace = { locator: Locator | null; pageIndex: number };
type Shown = {
  pageIndex: number;
  isLarge: boolean;
  place: OriginalPlace | null;
  /** The words of the search result that led here. */
  marks: readonly OriginalMark[];
  /** The page that the reader came to from the text, which always has a way back. */
  from?: number | undefined;
};

const noMarks: readonly OriginalMark[] = [];

const pageOf = (locator: Locator | null | undefined) => locator?.source[0]?.pageIndex ?? 0;
const marksOf = ({ source, quote }: Locator): readonly OriginalMark[] => source.flatMap(({ pageIndex, boxes }) => (
  boxes.map((box) => ({ pageIndex, box, text: quote.exact, isCurrent: true }))
));
const namesPageOnly = ({ quote, ranges }: Locator) => quote.exact === '' && ranges.length === 0;

/** Null when the words are not in this text. The nearest place would be the wrong one. */
function placeIn(document: ReflowDocument, locator: Locator): { position: Locator; ranges: readonly TextRange[] } | null {
  const resolution = resolveLocator(document, locator);
  const ranges = resolution.status === 'unresolved' ? [] : resolution.ranges;
  const first = ranges[0] ?? (namesPageOnly(locator) ? resolvePosition(document, locator)?.range : undefined);
  const position = first && createPosition(document, first.blockId, first.start);
  return position ? { position, ranges } : null;
}

/** Whether the book or its original pages are shown, and every way from one place to another. */
export function useReadingMode({ bookId, pdf, text, newer, status, hasFailed, reading, reaches, onMoved, say }: {
  bookId: string | null;
  pdf: PDFDocumentProxy | null;
  text: BookText | null;
  /** A longer or better text that waits to be shown. */
  newer: BookText | null;
  status: TextStatus | null;
  /** There is no text, and there will be none. */
  hasFailed: boolean;
  reading: ReturnType<typeof usePosition>;
  reaches: (pageIndex: number) => boolean;
  onMoved: () => void;
  say: (message: ReaderMessage) => void;
}) {
  const { position, move, show, isAdviceSeen, answerAdvice } = reading;
  const [mode, setMode] = useState<ReadingMode | null>(null);
  const [original, setOriginal] = useState<Shown>({ pageIndex: 0, isLarge: false, place: null, marks: noMarks });
  const [jumps, setJumps] = useState(0);
  const [found, setFound] = useState<Found | null>(null);
  const [before, setBefore] = useState<Locator | null>(null);
  const textPlace = useRef<TextPlace | null>(null);
  const hasStarted = useRef(false);
  const shownSince = useRef(0);
  /** The text came by itself. Nobody has asked for it. */
  const cameByItself = useRef(false);
  /** The reader left off in the text, so the text that comes back is what was asked for. */
  const hadTextPlace = useRef(false);
  const isUntouched = useUntouched(mode === 'text');
  const isPressing = usePressing();
  const leftAt = useRef(-Infinity);
  const wanted = useRef<WantedPlace | null>(null);
  const latestPosition = useRef(position);
  latestPosition.current = position;
  /** A page that is going over would land after the jump and undo it, so every way to another place ends it first. */
  const endTurn = useRef<(() => void) | null>(null);

  // The longest text knows best, also while it waits to be shown. It can take back what a part said.
  const latestAdvice = (newer ?? text)?.advice ?? null;
  const advice = isAdviceSeen ? null : latestAdvice;
  const isAdvised = advice !== null;
  const canRead = reaches(original.pageIndex) || original.from === original.pageIndex;

  const leave = useCallback(() => {
    endTurn.current?.();
    const now = performance.now();
    const isNewSearch = now - leftAt.current > sameSearchMs;
    leftAt.current = now;
    const from = latestPosition.current?.locator ?? pageLocator(0);
    setBefore((previous) => (previous && !isNewSearch ? previous : from));
  }, []);
  useEffect(() => {
    if (!before) return;
    const timer = window.setTimeout(() => setBefore(null), returnMs);
    return () => window.clearTimeout(timer);
  }, [before]);

  const jumpInText = useCallback((locator: Locator) => {
    endTurn.current?.();
    move('text', locator);
    setJumps((count) => count + 1);
  }, [move]);

  const showPage = useCallback((shown: Shown) => {
    textPlace.current = null;
    hasStarted.current = true;
    setOriginal((previous) => ({ from: previous.from, ...shown }));
    setMode('original');
  }, []);

  /** Coming straight back leads to the same words. */
  const leaveText = useCallback((shown: Shown) => {
    endTurn.current?.();
    showPage({ ...shown, from: shown.pageIndex });
    textPlace.current = { locator: latestPosition.current?.locator ?? null, pageIndex: shown.pageIndex };
    if (isAdvised) answerAdvice();
    move('original', pageLocator(shown.pageIndex));
  }, [showPage, isAdvised, answerAdvice, move]);

  /** Shows a place where it is read now. Words that are not in the text are shown on their original page. */
  const goTo = useCallback((locator: Locator, isMatch = false) => {
    const pageIndex = pageOf(locator);
    if (mode === 'text' && text) {
      const place = placeIn(text.document, locator);
      if (place) {
        leave();
        jumpInText(place.position);
        if (place.ranges.length > 0) setFound({ ranges: place.ranges });
        return;
      }
      const isLater = text.soFar !== null && pageIndex >= text.soFar.pages;
      if (!namesPageOnly(locator)) say({ text: isLater ? bookTexts.highlightNotYet : texts.placeOnOriginal, kind: 'brief' });
    }
    (mode === 'text' ? leaveText : showPage)({
      pageIndex, isLarge: false, place: { pageIndex, box: locator.source[0]?.boxes[0] }, marks: isMatch ? marksOf(locator) : noMarks,
    });
  }, [mode, text, leave, jumpInText, leaveText, showPage, say]);

  // What is shown first depends on what is stored: the text when there is one, unless the original was
  // being read, or fits this book better and nobody has chosen yet.
  useEffect(() => {
    if (mode || !pdf || !status || position === undefined) return;
    wanted.current ??= bookId === null ? null : takePlace(bookId);
    const wasOriginal = position?.mode === 'original';
    const hasText = status.isReadable && !hasFailed;
    if (hasText && !wasOriginal && !text) return;
    const target = wanted.current?.locator ?? null;
    const place = hasText && !wasOriginal && text ? (target ? placeIn(text.document, target) : undefined) : null;
    hadTextPlace.current = position?.mode === 'text';
    if (place !== null && !(position === null && isAdvised)) {
      if (place) {
        if (position) leave();
        move('text', place.position);
        setFound({ ranges: place.ranges });
      }
      cameByItself.current = position === null && !place;
      setMode('text');
      return;
    }
    const locator = target ?? position?.locator ?? null;
    const pageIndex = Math.min(pageOf(locator), pdf.numPages - 1);
    setOriginal({
      pageIndex, isLarge: false, place: target ? { pageIndex, box: target.source[0]?.boxes[0] } : null,
      marks: target && wanted.current?.isMatch ? marksOf(target) : noMarks,
    });
    textPlace.current = wasOriginal || target ? null : { locator, pageIndex };
    hasStarted.current = wasOriginal || target !== null;
    shownSince.current = performance.now();
    setMode('original');
  }, [mode, pdf, status, position, text, hasFailed, isAdvised, bookId, leave, move]);

  useEffect(() => onPlaceWanted(() => {
    if (!mode || bookId === null) return;
    const place = takePlace(bookId);
    if (place) goTo(place.locator, place.isMatch);
  }), [mode, bookId, goTo]);

  const showText = useCallback((isAsked: boolean) => {
    const place = textPlace.current;
    // Without a move from page to page the text stays exactly where it was left.
    const isSamePage = place?.pageIndex === original.pageIndex;
    if (isAsked && isAdvised) answerAdvice();
    // Only what the reader chose is stored, so that the next opening is free to begin as a first one.
    (isAsked ? move : show)('text', (isSamePage && place?.locator) || pageLocator(original.pageIndex));
    if (!isSamePage) setJumps((count) => count + 1);
    cameByItself.current = !isAsked && !hadTextPlace.current;
    hasStarted.current = true;
    setMode('text');
  }, [original.pageIndex, isAdvised, answerAdvice, move, show]);

  const showOriginal = useCallback(
    (pageIndex: number, isLarge: boolean) => leaveText({ pageIndex, isLarge, place: null, marks: noMarks }), [leaveText],
  );
  /** The original of what is being read, and not of all that is on screen. `first` is for a book without a place. */
  const showOriginalHere = useCallback((first: number) => {
    endTurn.current?.();
    const locator = latestPosition.current?.locator;
    showOriginal(locator ? pageOf(locator) : first, false);
  }, [showOriginal]);

  useEffect(() => {
    if (!canRead || mode !== 'original' || hasStarted.current) return;
    hasStarted.current = true;
    if (!isAdvised && !isPressing.current && performance.now() - shownSince.current < quickMs) showText(false);
  }, [canRead, isAdvised, isPressing, mode, showText]);

  // In a long book the advice comes after its first pages were shown. Whoever reads them already is only told.
  const readPage = pageOf(position?.locator);
  useEffect(() => {
    if (!isAdvised || mode !== 'text' || !cameByItself.current || !isUntouched.current) return;
    showPage({ pageIndex: readPage, isLarge: false, place: null, marks: noMarks });
  }, [isAdvised, mode, isUntouched, readPage, showPage]);

  const keepText = useCallback(() => {
    answerAdvice();
    move('text', latestPosition.current?.locator ?? pageLocator(0));
  }, [answerAdvice, move]);

  // Without a text the original pages are all there is.
  useEffect(() => { if (hasFailed && pdf) setMode('original'); }, [hasFailed, pdf]);

  const onPage = useCallback((pageIndex: number) => {
    setOriginal((previous) => (previous.pageIndex === pageIndex ? previous : { ...previous, pageIndex }));
    move('original', pageLocator(pageIndex));
    onMoved();
  }, [move, onMoved]);

  const onPosition = useCallback((locator: Locator) => {
    // The next step may come before React has rendered this one.
    latestPosition.current = { mode: 'text', locator };
    move('text', locator);
    onMoved();
  }, [move, onMoved]);

  const clearMarks = useCallback(() => {
    setOriginal((previous) => (previous.marks.length === 0 ? previous : { ...previous, marks: noMarks }));
  }, []);

  const onStarted = useCallback(() => { hasStarted.current = true; }, []);
  const goBack = useCallback(() => {
    if (before) jumpInText(before);
    setBefore(null);
  }, [before, jumpInText]);

  return {
    mode, original, canRead, advice, latestAdvice, readPage, isUntouched, jumps, found, before, keepText, onPage, onPosition, onStarted, showText, showOriginal, showOriginalHere, goTo, leave, goBack, clearMarks, endTurn,
    /** For the text, also while the original pages are shown and it waits hidden. */
    textPosition: mode === 'text' ? position?.locator ?? null : textPlace.current?.locator ?? null,
  };
}
