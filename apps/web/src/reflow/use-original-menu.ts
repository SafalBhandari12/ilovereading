import { useCallback, useEffect, useRef, useState } from 'react';
import type { Locator } from '../document/model';
import type { ReadingMode } from '../storage/reading';
import { placeOf } from './use-selection';
import type { ReaderMenu } from './use-selection';

/** The menu of words and highlights on the original pages. The pages say what was chosen, and this keeps it. */
export function useOriginalMenu({ mode, focusBook }: { mode: ReadingMode | null; focusBook: () => void }) {
  const element = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState<{ menu: ReaderMenu; byKeyboard: boolean } | null>(null);

  const close = useCallback(() => {
    setShown(null);
    window.getSelection()?.removeAllRanges();
    focusBook();
  }, [focusBook]);

  useEffect(() => { if (shown?.byKeyboard) element.current?.querySelector('button')?.focus(); }, [shown]);
  useEffect(() => { setShown(null); }, [mode]);

  const isHighlight = shown?.menu.kind === 'highlight';
  useEffect(() => {
    if (!isHighlight) return;
    const onPress = ({ target }: PointerEvent) => { if (!element.current?.contains(target as Node)) setShown(null); };
    document.addEventListener('pointerdown', onPress, true);
    return () => document.removeEventListener('pointerdown', onPress, true);
  }, [isHighlight]);

  const onSelection = useCallback((locator: Locator, rect: DOMRect, byKeyboard: boolean) => {
    setShown({ menu: { kind: 'selection', locator, place: placeOf(rect, window.matchMedia('(pointer: coarse)').matches) }, byKeyboard });
  }, []);
  const onSelectionEnd = useCallback(() => {
    setShown((open) => (open?.menu.kind === 'selection' && !element.current?.contains(document.activeElement) ? null : open));
  }, []);
  const onHighlight = useCallback((id: string, rect: DOMRect, byKeyboard: boolean) => {
    setShown({ menu: { kind: 'highlight', id, place: placeOf(rect, false) }, byKeyboard });
  }, []);

  return { element, open: shown?.menu ?? null, close, onSelection, onSelectionEnd, onHighlight };
}
