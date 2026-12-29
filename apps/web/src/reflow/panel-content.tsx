import type { ReactNode } from 'react';
import { bookTexts } from './book-texts';
import type { BookText } from './build-text';
import type { CoverageNote } from './coverage-notes';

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
