import { useContext, useLayoutEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { TextBlock } from '../document/model';
import { BlocksContext } from './book-context';
import { bookTexts } from './book-texts';
import { noteBlocks, noteStart } from './note-text';

/** Space between the card and the mark, and between the card and the edge of the window. */
const [distance, margin] = [8, 12];

/** Below the mark, or above it when there is more room. */
function placeCard(card: HTMLElement, mark: HTMLElement) {
  const at = mark.getBoundingClientRect();
  const { width, height } = card.getBoundingClientRect();
  const { clientWidth, clientHeight } = document.documentElement;
  const left = Math.min(Math.max(margin, (at.left + at.right - width) / 2), clientWidth - width - margin);
  const isBelow = at.bottom + distance + height + margin <= clientHeight || at.top < clientHeight / 2;
  const top = isBelow ? Math.min(at.bottom + distance, clientHeight - height - margin) : at.top - distance - height;
  card.style.left = `${left}px`;
  card.style.top = `${Math.max(margin, top)}px`;
}

function NoteCard({ mark, name, onClose, children }: { mark: HTMLElement; name: string; onClose: () => void; children: ReactNode }) {
  const card = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const element = card.current;
    if (!element) return;
    element.showPopover();
    placeCard(element, mark);
    element.focus({ preventScroll: true });
    // The mark moves away under the card.
    const close = ({ target }: Event) => { if (!(target instanceof Node && element.contains(target))) element.hidePopover(); };
    window.addEventListener('scroll', close, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('scroll', close, true);
      window.removeEventListener('resize', close);
    };
  }, [mark]);

  // Events of a portal also reach the page that holds the mark, which would turn it.
  return createPortal(
    <div
      ref={card} popover="auto" role="dialog" aria-label={name} tabIndex={-1} className="reflow-note-card"
      onToggle={({ newState }) => { if (newState === 'closed') onClose(); }}
      onKeyDown={(event) => event.stopPropagation()} onClick={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()} onPointerUp={(event) => event.stopPropagation()}
      onCopy={(event) => event.stopPropagation()}
    >
      {children}
      <footer><button type="button" onClick={() => card.current?.hidePopover()}>{bookTexts.close}</button></footer>
    </div>,
    mark.closest('.reflow-reader') ?? document.body,
  );
}

/**
 * The mark of a footnote, which shows the note in a small card. It is no `<button>`, because browsers do not
 * let readers select the text of one, and this text belongs to the sentence.
 */
export function NoteMark({ mark, noteId, render, children }: {
  mark: string;
  noteId: string;
  /** The text of a paragraph of the note from an offset on. */
  render: (block: TextBlock, start: number) => ReactNode;
  children: ReactNode;
}) {
  const blocks = useContext(BlocksContext);
  const element = useRef<HTMLSpanElement>(null);
  /** Counts the openings, 0 while closed. A closed card says so a moment later, when it may be open again. */
  const [opening, setOpening] = useState(0);
  const openings = useRef(0);
  const isOpen = opening > 0;
  const wasOpen = useRef(false);
  const open = () => {
    openings.current += 1;
    setOpening(openings.current);
  };
  const note = isOpen ? noteBlocks(blocks, noteId) : [];

  return (
    <>
      <span
        ref={element} className="reflow-note-mark" role="button" tabIndex={0}
        aria-label={bookTexts.showNote(mark)} aria-haspopup="dialog" aria-expanded={isOpen}
        // The press itself closes an open card, and must not open it again.
        onPointerDown={() => { wasOpen.current = isOpen; }}
        onClick={() => { if (!wasOpen.current && window.getSelection()?.isCollapsed !== false) open(); }}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' && event.key !== ' ') return;
          event.preventDefault();
          event.stopPropagation();
          open();
        }}
      >
        {children}
      </span>
      {note.length > 0 && element.current && (
        <NoteCard
          key={opening} mark={element.current} name={bookTexts.noteName(mark)}
          onClose={() => setOpening((now) => (now === opening ? 0 : now))}
        >
          {note.map((block, index) => <p key={block.id}>{render(block, index === 0 ? noteStart(block.text, mark) : 0)}</p>)}
        </NoteCard>
      )}
    </>
  );
}
