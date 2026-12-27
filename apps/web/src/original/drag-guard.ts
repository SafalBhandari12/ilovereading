/** The letter under a point. Safari and older browsers only know the second way. */
function letterAt(x: number, y: number): { node: Text; offset: number } | null {
  const position = 'caretPositionFromPoint' in document ? document.caretPositionFromPoint(x, y) : null;
  const range = position ? null : document.caretRangeFromPoint?.(x, y);
  const [node, offset] = position ? [position.offsetNode, position.offset] : [range?.startContainer, range?.startOffset ?? 0];
  const isUnderPoint = node instanceof Text && document.elementFromPoint(x, y) === node.parentElement;
  return isUnderPoint && node.parentElement?.closest('.original-text') ? { node, offset } : null;
}

/** The nearer end of the word that a letter belongs to. */
function wordEnd(text: string, offset: number) {
  const from = offset - (/\S*$/.exec(text.slice(0, offset))?.[0].length ?? 0);
  const to = offset + (/^\S*/.exec(text.slice(offset))?.[0].length ?? 0);
  return offset - from <= to - offset ? from : to;
}

/**
 * Keeps a selection where the pointer is. The words of a page are placed one by one, so over the
 * empty paper between them browsers select everything up to the end of the page. While the mouse
 * is down an unselectable sheet lies behind the words. Chromium before 148 and WebKit also need it
 * right after the last selected word. The method comes from the PDF.js viewer.
 */
export function guardDrags(root: HTMLElement): () => void {
  const controller = new AbortController();
  const { signal } = controller;
  const layers = () => root.querySelectorAll<HTMLElement>('.original-text');
  let isDown = false;
  let previous: Range | null = null;

  const sheetOf = (layer: Element | null | undefined) => layer?.querySelector<HTMLElement>('.original-sheet');
  const reset = () => {
    for (const layer of layers()) {
      const sheet = sheetOf(layer);
      if (sheet && layer.lastElementChild !== sheet) layer.append(sheet);
      sheet?.style.removeProperty('user-select');
      sheet?.style.removeProperty('-webkit-user-select');
      layer.removeAttribute('data-selecting');
    }
    root.removeAttribute('data-selecting');
    previous = null;
  };

  root.addEventListener('pointerdown', ({ pointerType, button }) => {
    if (pointerType !== 'mouse' || button !== 0) return;
    isDown = true;
  }, { signal });

  // Left to the browser, a drag that starts on empty paper selects nothing, or everything above it.
  // Here it starts at the first word that it reaches.
  let isFromPaper = false;
  root.addEventListener('mousedown', (event) => {
    isFromPaper = isDown && !event.shiftKey && event.detail === 1 && event.target instanceof Element
      && event.target.matches('.original-text, .original-sheet');
    if (!isFromPaper) return;
    event.preventDefault();
    document.getSelection()?.removeAllRanges();
    root.focus({ preventScroll: true });
  }, { signal });
  document.addEventListener('pointermove', ({ clientX, clientY }) => {
    const letter = isDown && isFromPaper ? letterAt(clientX, clientY) : null;
    const selection = document.getSelection();
    if (!letter || !selection) return;
    if (selection.anchorNode && root.contains(selection.anchorNode)) selection.extend(letter.node, letter.offset);
    else selection.collapse(letter.node, wordEnd(letter.node.data, letter.offset));
  }, { signal });

  for (const name of ['pointerup', 'pointercancel'] as const) {
    document.addEventListener(name, () => {
      if (!isDown) return;
      isDown = false;
      isFromPaper = false;
      reset();
    }, { signal, capture: true });
  }
  window.addEventListener('blur', () => { isDown = false; reset(); }, { signal });

  const keepsPlace = /\bFirefox\//.test(navigator.userAgent)
    || Number(/Chrome\/(\d+)/.exec(navigator.userAgent)?.[1] ?? 0) >= 148;

  document.addEventListener('selectionchange', () => {
    if (!isDown) return;
    const selection = document.getSelection();
    const range = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;
    if (!range || range.collapsed || !range.intersectsNode(root)) return;
    // Links lie over the words, and a drag across one must not stop there.
    root.dataset.selecting = 'true';
    for (const layer of layers()) layer.toggleAttribute('data-selecting', range.intersectsNode(layer));
    if (keepsPlace || isFromPaper) return;

    const movesStart = previous !== null && (range.compareBoundaryPoints(Range.END_TO_END, previous) === 0
      || range.compareBoundaryPoints(Range.START_TO_END, previous) === 0);
    previous = range.cloneRange();
    const container = movesStart ? range.startContainer : range.endContainer;
    let word = container instanceof Text ? container.parentElement : null;
    if (!movesStart && range.endOffset === 0 && word?.previousElementSibling) word = word.previousElementSibling as HTMLElement;
    const layer = word?.closest('.original-text');
    const sheet = sheetOf(layer);
    if (!word || !sheet || word === layer) return;
    sheet.style.setProperty('user-select', 'text');
    sheet.style.setProperty('-webkit-user-select', 'text');
    if (movesStart) word.before(sheet);
    else word.after(sheet);
  }, { signal });

  return () => {
    controller.abort();
    reset();
  };
}
