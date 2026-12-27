import { useLayoutEffect, useRef } from 'react';
import { ActionButton } from '../action-button';
import { bookTexts } from './book-texts';
import type { BookText } from './build-text';
import type { CoverageNote } from './coverage-notes';
import type { PlacedHighlight } from './highlights';

export function HighlightList({ highlights, soFar, isStored, onGoTo, onRemove }: {
  highlights: readonly PlacedHighlight[];
  soFar: BookText['soFar'];
  isStored: boolean;
  onGoTo: (highlight: PlacedHighlight) => void;
  onRemove: (id: string) => void;
}) {
  const list = useRef<HTMLUListElement>(null);
  const removedAt = useRef<number | null>(null);

  // The pressed button leaves with its highlight, so the focus moves to the next one.
  useLayoutEffect(() => {
    if (removedAt.current === null) return;
    const buttons = list.current?.querySelectorAll<HTMLButtonElement>('.reflow-remove') ?? [];
    const next = buttons[Math.min(removedAt.current, buttons.length - 1)];
    removedAt.current = null;
    (next ?? list.current?.closest('.reflow-panel')?.querySelector('button'))?.focus();
  }, [highlights]);

  return (
    <>
      <p className="reflow-hint">{isStored ? 'Saved on this device.' : 'Kept only until you close or reload this tab.'}</p>
      {highlights.length === 0 && <p>Select text on the page, then choose Highlight.</p>}
      <ul ref={list} className="reflow-highlights">
        {highlights.map((highlight, index) => (
          <li key={highlight.id}>
            <blockquote>{highlight.text}</blockquote>
            {!highlight.ranges && (
              <p className="reflow-hint">
                {soFar && (highlight.pageIndex ?? 0) >= soFar.pages
                  ? bookTexts.highlightNotYet
                  : 'These words were not found in this version of the text, so they are marked only on the original page.'}
              </p>
            )}
            <div className="reflow-buttons">
              <ActionButton disabled={!highlight.ranges && highlight.pageIndex === null} onClick={() => onGoTo(highlight)}>
                {highlight.ranges || highlight.pageIndex === null ? 'Go to' : `View original page ${highlight.pageIndex + 1}`}
              </ActionButton>
              <button
                type="button" className="reflow-remove"
                onClick={() => { removedAt.current = index; onRemove(highlight.id); }}
              >
                Remove
              </button>
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

const noteGroups = [
  { kind: 'warning', title: 'Check against the original' },
  { kind: 'left-out', title: 'Left out of the text' },
  { kind: 'picture', title: 'Shown as pictures' },
] as const;

export function CoverageNotes({ notes, summary, soFar, advice }: {
  notes: readonly CoverageNote[];
  summary: string;
  soFar: BookText['soFar'];
  advice: BookText['advice'];
}) {
  return (
    <>
      <p>This text was rebuilt from the PDF. The original file is unchanged.</p>
      {soFar && <p>{bookTexts.onlySoFar(soFar)}</p>}
      {advice && <p>{advice.text}</p>}
      {notes.length === 0 && <p>{summary}</p>}
      {noteGroups.map(({ kind, title }) => {
        const group = notes.filter((note) => note.kind === kind);
        return group.length > 0 && (
          <section key={kind} className="reflow-notes" data-kind={kind}>
            <h5>{title}</h5>
            <ul>
              {group.map((note) => (
                <li key={note.text}>
                  {note.text}
                  {note.removed && <ul>{note.removed.map((line) => <li key={line}>{line}</li>)}</ul>}
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </>
  );
}
