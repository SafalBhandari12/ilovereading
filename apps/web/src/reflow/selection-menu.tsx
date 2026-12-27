import { useLayoutEffect } from 'react';
import type { KeyboardEvent, RefObject } from 'react';
import type { HighlightColor } from '../storage/reading';
import { readerTexts as texts } from './reader-texts';
import type { MenuPlace } from './use-selection';

const gap = 10;
const touchHandle = 22;

export const highlightColours: readonly HighlightColor[] = ['yellow', 'green', 'blue', 'pink'];

/** What can be done with selected words or a highlight. What is left out is not offered. */
export type MenuActions = {
  /** The first is the one that “Highlight” uses. */
  colour: HighlightColor;
  onColour: (colour: HighlightColor) => void;
  onNote: () => void;
  onCopy: () => void;
  onDefine?: (() => void) | undefined;
  onCorrect?: (() => void) | undefined;
  /** Set for a highlight that exists. */
  onRemove?: (() => void) | undefined;
  hasNote?: boolean;
};

/** Arrow keys go from button to button, as in any toolbar. */
function moveFocus(event: KeyboardEvent<HTMLDivElement>) {
  const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
  if (!step) return;
  const buttons = [...event.currentTarget.querySelectorAll('button')];
  const at = buttons.indexOf(document.activeElement as HTMLButtonElement);
  buttons[(at + step + buttons.length) % buttons.length]?.focus();
  event.preventDefault();
}

export function SelectionMenu({ place, actions, ref }: {
  place: MenuPlace;
  actions: MenuActions;
  ref: RefObject<HTMLDivElement | null>;
}) {
  const { colour, onColour, onNote, onCopy, onDefine, onCorrect, onRemove, hasNote } = actions;
  const isHighlight = onRemove !== undefined;

  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    const { offsetWidth: width, offsetHeight: height } = box;
    const { clientWidth, clientHeight } = document.documentElement;
    const left = Math.min(Math.max(gap, place.left - width / 2), clientWidth - width - gap);
    const above = place.top - height - gap;
    const below = place.bottom + gap + (place.isTouch ? touchHandle : 0);
    const fitsBelow = below + height <= clientHeight - gap;
    // Touch browsers draw their own menu above the selection.
    const isAbove = place.isTouch ? !fitsBelow : above >= gap;
    const top = Math.min(Math.max(gap, isAbove ? above : below), clientHeight - height - gap);
    box.style.insetInlineStart = `${left}px`;
    box.style.insetBlockStart = `${top}px`;
  }, [place, ref, isHighlight, hasNote]);

  const others = isHighlight ? highlightColours : highlightColours.filter((other) => other !== colour);
  return (
    <div
      ref={ref} className="reflow-menu" role="toolbar" aria-label={isHighlight ? texts.highlight : texts.selected}
      // Keeps the text selected while a button is pressed.
      onMouseDown={(event) => event.preventDefault()} onKeyDown={moveFocus}
    >
      <div className="reflow-menu-row">
        {!isHighlight && (
          <button type="button" className="reflow-menu-main" onClick={() => onColour(colour)}>
            <span className="reflow-swatch" data-color={colour} aria-hidden="true" />{texts.highlight}
          </button>
        )}
        <div role="group" aria-label={texts.colour} className="reflow-swatches">
          {others.map((other) => (
            <button
              key={other} type="button" aria-label={texts.colours[other]} title={texts.colours[other]}
              aria-pressed={isHighlight ? other === colour : undefined} onClick={() => onColour(other)}
            >
              <span className="reflow-swatch" data-color={other} />
            </button>
          ))}
        </div>
        {isHighlight && <button type="button" onClick={onRemove}>{texts.removeHighlight}</button>}
      </div>
      <div className="reflow-menu-row">
        <button type="button" onClick={onNote}>{hasNote ? texts.editNote : texts.addNote}</button>
        <button type="button" onClick={onCopy}>{texts.copy}</button>
        {onDefine && <button type="button" onClick={onDefine}>{texts.define}</button>}
        {onCorrect && <button type="button" onClick={onCorrect}>{texts.correct}</button>}
      </div>
    </div>
  );
}
