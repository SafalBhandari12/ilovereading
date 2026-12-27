import { useCallback, useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, RefObject } from 'react';
import type { Locator, ReflowDocument } from '../document/model';
import { wordRanges } from '../reflow/locator';
import { guardDrags } from './drag-guard';
import { locatorOf, placeInBook } from './page-locator';
import { selectionOn } from './page-text';
import type { PageText } from './page-text';

type Word = { page: PageText; start: number; end: number };
type KeySelection = { anchor: Word; focus: Word };

/** A page with large pictures may take long to say where its letters are. The estimate is good enough then. */
const exactMs = 1500;
/** Pages between the ends of a selection that stay, so that its words can be read. */
const maxPages = 12;

const clip = (rect: DOMRect, area: DOMRect) => {
  const [left, top] = [Math.max(rect.left, area.left), Math.max(rect.top, area.top)];
  return new DOMRect(left, top, Math.max(0, Math.min(rect.right, area.right) - left), Math.max(0, Math.min(rect.bottom, area.bottom) - top));
};

function rangeOf(from: Word, to: Word): Range | null {
  const place = ({ page }: Word, offset: number, isEnd: boolean) => {
    const piece = page.pieces.find(({ start, text }) => (isEnd ? offset <= start + text.length : offset < start + text.length));
    return piece && { node: piece.node, offset: Math.max(0, offset - piece.start) };
  };
  const [start, end] = [place(from, from.start, false), place(to, to.end, true)];
  if (!start || !end) return null;
  const range = document.createRange();
  range.setStart(start.node, start.offset);
  range.setEnd(end.node, end.offset);
  return range;
}

const isSame = (a: Word, b: Word) => a.page.pageIndex === b.page.pageIndex && a.start === b.start;
const comesBefore = (a: Word, b: Word) => a.page.pageIndex < b.page.pageIndex || (a.page.pageIndex === b.page.pageIndex && a.start <= b.start);

/** Turns the browser's own selection over the text layers into places in the file, for mouse, touch and keyboard. */
export function useTextSelection({ scroller, book, onSelection, onSelectionEnd }: {
  scroller: RefObject<HTMLDivElement | null>;
  book: ReflowDocument | null | undefined;
  onSelection: ((locator: Locator, rect: DOMRect, byKeyboard: boolean) => void) | undefined;
  onSelectionEnd: (() => void) | undefined;
}) {
  const layers = useRef(new Map<number, PageText>());
  const keys = useRef<KeySelection | null>(null);
  const hasReported = useRef(false);
  const generation = useRef(0);
  const [isByKeyboard, setIsByKeyboard] = useState(false);
  /** Pages that hold an end of the selection. Without them the browser would drop it. */
  const [held, setHeld] = useState<readonly number[]>([]);
  const latest = useRef({ book, onSelection, onSelectionEnd });
  latest.current = { book, onSelection, onSelectionEnd };

  const pageTexts = useCallback(() => [...layers.current.values()].sort((a, b) => a.pageIndex - b.pageIndex), []);

  const report = useCallback(async (byKeyboard: boolean) => {
    const root = scroller.current;
    const selection = document.getSelection();
    if (!root || !selection) return;
    generation.current += 1;
    const own = generation.current;
    const range = selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
    const isInside = range !== null && !range.collapsed && range.intersectsNode(root);
    const read = () => (isInside ? pageTexts().flatMap((page) => selectionOn(page, range) ?? []) : []);
    const parts = read();
    const [first, last] = [parts[0]?.page.pageIndex, parts.at(-1)?.page.pageIndex];
    const pages = first === undefined || last === undefined ? [] : last - first < maxPages
      ? Array.from({ length: last - first + 1 }, (_, index) => first + index) : [first, last];
    setHeld((previous) => (previous.join() === pages.join() ? previous : pages));
    if (parts.length === 0 || parts.length !== pages.length || last! - first! >= maxPages) {
      if (hasReported.current) latest.current.onSelectionEnd?.();
      hasReported.current = false;
      return;
    }
    if (!latest.current.onSelection) return;
    await Promise.race([
      Promise.all(parts.map(({ page }) => page.makeExact())).catch(() => undefined),
      new Promise((resolve) => { window.setTimeout(resolve, exactMs); }),
    ]);
    if (generation.current !== own) return;
    const locator = locatorOf(parts);
    if (!locator) return;
    const { book, onSelection } = latest.current;
    hasReported.current = true;
    onSelection?.(book ? placeInBook(book, locator) : locator, clip(range!.getBoundingClientRect(), root.getBoundingClientRect()), byKeyboard);
  }, [pageTexts, scroller]);

  const stopKeys = useCallback(() => {
    keys.current = null;
    setIsByKeyboard(false);
  }, []);

  useEffect(() => {
    const root = scroller.current;
    if (!root) return;
    let timer = 0;
    let isPressed = false;
    let isTouch = false;
    const schedule = () => {
      window.clearTimeout(timer);
      if (!isPressed) timer = window.setTimeout(() => void report(false), isTouch ? 250 : 60);
    };
    /** Learning where the letters are costs time, so it waits until somebody is about to touch them. */
    const refine = (target: EventTarget | null) => {
      const layer = target instanceof Element ? target.closest<HTMLElement>('.original-page') : null;
      const page = layer && layers.current.get(Number(layer.dataset.page) - 1);
      if (!page) return;
      page.makeExact().then(() => {
        const selection = document.getSelection();
        const isInUse = selection && selection.rangeCount > 0 && layer.contains(selection.anchorNode);
        if (!isPressed && !isInUse) page.refit();
      }, () => undefined);
    };
    const onOver = ({ target, relatedTarget }: PointerEvent) => {
      const from = relatedTarget instanceof Element ? relatedTarget.closest('.original-page') : null;
      if (target instanceof Element && target.closest('.original-page') !== from) refine(target);
    };
    const onScroll = () => { if (hasReported.current) schedule(); };
    const onDown = (event: PointerEvent) => {
      if (!root.contains(event.target as Node)) return;
      isTouch = event.pointerType === 'touch';
      // A long press may never send pointerup, so only a mouse holds the report back.
      isPressed = event.pointerType === 'mouse';
      if (isTouch) refine(event.target);
      stopKeys();
    };
    const onRelease = () => {
      if (!isPressed && !isTouch) return;
      isPressed = false;
      schedule();
    };
    document.addEventListener('selectionchange', schedule);
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('pointerup', onRelease, true);
    document.addEventListener('pointercancel', onRelease, true);
    root.addEventListener('scroll', onScroll, { passive: true });
    root.addEventListener('pointerover', onOver, { passive: true });
    const stopGuard = guardDrags(root);
    return () => {
      window.clearTimeout(timer);
      generation.current += 1;
      document.removeEventListener('selectionchange', schedule);
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('pointerup', onRelease, true);
      document.removeEventListener('pointercancel', onRelease, true);
      root.removeEventListener('scroll', onScroll);
      root.removeEventListener('pointerover', onOver);
      stopGuard();
    };
  }, [report, scroller, stopKeys]);

  const register = useCallback((pageIndex: number, text: PageText | null) => {
    if (text) layers.current.set(pageIndex, text);
    else layers.current.delete(pageIndex);
  }, []);

  function select(next: KeySelection) {
    keys.current = next;
    const isForward = comesBefore(next.anchor, next.focus);
    const range = rangeOf(isForward ? next.anchor : next.focus, isForward ? next.focus : next.anchor);
    const selection = document.getSelection();
    if (!range || !selection) return;
    selection.removeAllRanges();
    selection.addRange(range);
    const [root, word] = [scroller.current, rangeOf(next.focus, next.focus)?.getBoundingClientRect()];
    if (!root || !word) return;
    const area = root.getBoundingClientRect();
    if (word.bottom > area.bottom - 24) root.scrollTop += word.bottom - area.bottom + 80;
    if (word.top < area.top + 8) root.scrollTop -= area.top - word.top + 80;
  }

  function onNextLine(words: readonly Word[], at: number, direction: 1 | -1) {
    const place = (word: Word) => rangeOf(word, word)?.getBoundingClientRect();
    const from = place(words[at]!);
    if (!from) return at;
    let line: number | null = null;
    let best = { index: at, distance: Infinity };
    for (let index = at + direction; words[index]; index += direction) {
      const rect = place(words[index]!);
      if (!rect || Math.abs(rect.top - from.top) < from.height / 2) continue;
      line ??= rect.top;
      if (Math.abs(rect.top - line) > rect.height / 2) break;
      const distance = Math.abs(rect.left + rect.width / 2 - from.left - from.width / 2);
      if (distance < best.distance) best = { index, distance };
    }
    return best.index;
  }

  /** Returns true when the key belonged to selecting words. */
  function onKey(event: KeyboardEvent): boolean {
    const root = scroller.current;
    const active = keys.current;
    if (!root || event.target !== root) return false;
    if (event.key === 'Escape' && active) {
      stopKeys();
      document.getSelection()?.removeAllRanges();
      return true;
    }
    if (event.key === 'Enter' && (active || hasReported.current)) {
      void report(true);
      return true;
    }
    if (event.key !== 'Enter' && !(active && event.key.startsWith('Arrow'))) return false;
    const words = pageTexts().flatMap((page) => wordRanges(page.text, 0, page.text.length).map((range): Word => ({ page, ...range })));
    if (!active) {
      const area = root.getBoundingClientRect();
      const first = words.find((word) => {
        const rect = rangeOf(word, word)?.getBoundingClientRect();
        return rect && rect.top >= area.top && rect.bottom <= area.bottom && rect.left >= area.left && rect.right <= area.right;
      });
      if (!first) return false;
      setIsByKeyboard(true);
      select({ anchor: first, focus: first });
      return true;
    }
    const at = words.findIndex((word) => isSame(word, active.focus));
    if (at === -1) return false;
    const direction = event.key === 'ArrowLeft' || event.key === 'ArrowUp' ? -1 : 1;
    const isLine = event.key === 'ArrowUp' || event.key === 'ArrowDown';
    const next = isLine ? onNextLine(words, at, direction) : at + direction;
    const focus = words[Math.min(words.length - 1, Math.max(0, next))]!;
    select({ anchor: event.shiftKey ? active.anchor : focus, focus });
    return true;
  }

  /** The whole page instead of the whole view, of which only a few pages are there. */
  function selectPage(pageIndex: number) {
    const page = layers.current.get(pageIndex);
    const [first, last] = [page?.pieces[0], page?.pieces.at(-1)];
    if (!first || !last) return false;
    document.getSelection()?.setBaseAndExtent(first.node, 0, last.node, last.text.length);
    return true;
  }

  return { register, held, isByKeyboard, onKey, selectPage };
}
