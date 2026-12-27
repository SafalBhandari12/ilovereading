import { useLayoutEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import type { Annotation } from '../storage/reading';
import { bookTexts } from './book-texts';
import type { BookText } from './build-text';
import type { CoverageNote } from './coverage-notes';
import type { PlacedHighlight } from './highlights';
import { readerTexts as texts } from './reader-texts';

export type HighlightItem = {
  annotation: Annotation;
  /** Whether its words are in this text. `unknown` while there is no text to look in. */
  state: PlacedHighlight['state'] | 'unknown';
};

export function HighlightList({ items, soFar, isStored, onGoTo, onRemove }: {
  items: readonly HighlightItem[];
  soFar: BookText['soFar'];
  isStored: boolean;
  onGoTo: (annotation: Annotation) => void;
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
    (next ?? list.current?.closest('.reader-panel')?.querySelector('button'))?.focus();
  }, [items.length]);

  return (
    <>
      <p className="reflow-hint">{isStored ? texts.highlightsKept : texts.highlightsNotKept}</p>
      {items.length === 0 && <p>{texts.noHighlights}</p>}
      <ul ref={list} className="reflow-highlights">
        {items.map(({ annotation, state }, index) => {
          const { id, locator } = annotation;
          const pageIndex = locator.source[0]?.pageIndex;
          const isOnlyOriginal = state === 'unresolved' && pageIndex !== undefined;
          return (
            <li key={id} data-color={annotation.color ?? 'yellow'}>
              <blockquote>{locator.quote.exact}</blockquote>
              {isOnlyOriginal && <p className="reflow-hint">{soFar && pageIndex >= soFar.pages ? bookTexts.highlightNotYet : texts.onlyOnOriginal}</p>}
              <div className="reflow-buttons">
                <button type="button" onClick={() => onGoTo(annotation)}>
                  {isOnlyOriginal ? texts.viewOriginalPage(pageIndex + 1) : texts.goTo}
                </button>
                <button
                  type="button" className="reflow-remove"
                  onClick={() => { removedAt.current = index; onRemove(id); }}
                >
                  {texts.remove}
                </button>
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}

const noteGroups = [
  { kind: 'warning', title: 'Check against the original' },
  { kind: 'left-out', title: 'Left out of the text' },
  { kind: 'picture', title: 'Shown as pictures' },
] as const;

export function CoverageNotes({ notes, summary, soFar, advice, progress }: {
  notes: readonly CoverageNote[];
  summary: string;
  soFar: BookText['soFar'];
  advice: BookText['advice'];
  /** How a better text is coming along. */
  progress: ReactNode;
}) {
  return (
    <>
      {progress}
      <p>This text was rebuilt from the PDF. The original file is unchanged.</p>
      {soFar && <p>{bookTexts.onlySoFar(soFar)}</p>}
      {advice && <p>{advice.text}</p>}
      {notes.length === 0 && <p>{summary}</p>}
      {noteGroups.map(({ kind, title }) => {
        const group = notes.filter((note) => note.kind === kind);
        return group.length > 0 && (
          <section key={kind} className="reflow-notes" data-kind={kind}>
            <h4>{title}</h4>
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
