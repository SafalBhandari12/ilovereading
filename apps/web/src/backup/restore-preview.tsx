import { useState } from 'react';
import { ActionButton } from '../action-button';
import { displayName } from '../file-name';
import type { ConflictChoice, Conflicts } from '../storage/backup-merge';
import type { Preview, PreviewBook, RestoreMode } from '../storage/backup-restore';
import { closeRestore, lookAgain, startRestore } from './backup-work';
import { ReplaceDialog } from './replace-dialog';
import { texts } from './texts';

function conflictKinds({ notes, details, positions, corrections, groups, settings }: Conflicts) {
  return [
    notes > 0 && texts.conflictNotes(notes), details > 0 && texts.conflictDetails(details), positions > 0 && texts.conflictPositions(positions),
    corrections > 0 && texts.conflictCorrections(corrections), groups > 0 && texts.conflictGroups(groups), settings > 0 && texts.conflictSettings,
  ].filter((kind) => kind !== false);
}

const conflictChoices: [ConflictChoice, string][] = [['newest', texts.newest], ['mine', texts.mine], ['theirs', texts.theirs]];
const modes: [RestoreMode, string, string][] = [['merge', texts.merge, texts.mergeHelp], ['replace', texts.replace, texts.replaceHelp]];

/** What is in the backup, what it would change, and the choices before anything is written. */
export function RestorePreview({ preview, hasChanged, choice }: { preview: Preview; hasChanged: boolean; choice: { mode: RestoreMode; conflicts: ConflictChoice } }) {
  const [mode, setMode] = useState(choice.mode);
  const [conflicts, setConflicts] = useState(choice.conflicts);
  const [isAsking, setIsAsking] = useState(false);
  const [isLooking, setIsLooking] = useState(false);
  const { counts, books, added, here, free } = preview;
  const newBooks = books.filter(({ isHere }) => !isHere).length;
  const withoutPdf = books.filter(({ hasOriginal }) => !hasOriginal).length;
  const kinds = conflictKinds(preview.conflicts);
  const isTooLarge = free !== null && preview.needed[mode] > free;

  const restore = async () => {
    setIsLooking(true);
    const now = await lookAgain(mode);
    setIsLooking(false);
    if (!now || now.hasChanged) return;
    if (mode === 'replace' && !now.preview.here.isEmpty) setIsAsking(true);
    else void startRestore({ mode, conflicts }, now.preview);
  };
  return (
    <div className="backup-preview">
      <dl>
        <div><dt>{texts.madeOn}</dt><dd>{texts.made(preview.createdAt)}</dd></div>
        <div><dt>{texts.booksLabel}</dt><dd>{texts.newValue(counts.books, newBooks)}</dd></div>
        <div><dt>{texts.notesLabel}</dt><dd>{texts.newValue(counts.annotations, added.annotations)}</dd></div>
        {counts.corrections > 0 && <div><dt>{texts.correctionsLabel}</dt><dd>{texts.newValue(counts.corrections, added.corrections)}</dd></div>}
        {counts.collections > 0 && <div><dt>{texts.collectionsLabel}</dt><dd>{texts.newValue(counts.collections, added.collections)}</dd></div>}
        {counts.sessions > 0 && <div><dt>{texts.sessionsLabel}</dt><dd>{texts.newValue(counts.sessions, added.sessions)}</dd></div>}
        <div><dt>{texts.spaceLabel}</dt><dd>{texts.spaceValue(preview.needed[mode], free)}</dd></div>
      </dl>
      {books.length > 0 && <BookList books={books} />}
      {withoutPdf > 0 && <p className="backup-note" data-tone="warning">{texts.missingHere(withoutPdf)}</p>}
      {preview.unreadable > 0 && <p className="backup-note" data-tone="warning">{texts.unreadable(preview.unreadable)}</p>}
      {mode === 'merge' && preview.leftOut > 0 && <p className="backup-note" data-tone="warning">{texts.leftOut(preview.leftOut)}</p>}
      {!preview.hasPages && newBooks > 0 && <p className="backup-note">{texts.noPages}</p>}

      <fieldset>
        <legend>{texts.modeTitle}</legend>
        {modes.map(([value, label, help]) => (
          <label key={value} className="backup-choice">
            <input type="radio" name="restore-mode" checked={mode === value} onChange={() => setMode(value)} />
            <span>{label}<span className="backup-muted">{help}</span></span>
          </label>
        ))}
      </fieldset>
      {mode === 'merge' && kinds.length > 0 && (
        <fieldset aria-describedby="restore-conflicts">
          <legend>{texts.conflictTitle}</legend>
          <p id="restore-conflicts" className="backup-muted">{texts.conflictList(kinds)}</p>
          {conflictChoices.map(([value, label]) => (
            <label key={value} className="backup-choice">
              <input type="radio" name="restore-conflicts" checked={conflicts === value} onChange={() => setConflicts(value)} />
              <span>{label}</span>
            </label>
          ))}
        </fieldset>
      )}
      {hasChanged && <p role="alert">{texts.hasChanged}</p>}
      {isTooLarge && <p role="alert">{texts.noSpace}</p>}
      <div className="controls">
        <ActionButton className="primary" disabled={isTooLarge || isLooking} onClick={() => void restore()}>
          {mode === 'replace' && !here.isEmpty ? texts.replaceNow : texts.restore}
        </ActionButton>
        <button type="button" onClick={closeRestore}>{texts.notNow}</button>
      </div>
      {isAsking && (
        <ReplaceDialog here={here} onClose={() => setIsAsking(false)} onConfirm={() => {
          setIsAsking(false);
          void startRestore({ mode: 'replace', conflicts }, preview);
        }} />
      )}
    </div>
  );
}

function BookList({ books }: { books: readonly PreviewBook[] }) {
  return (
    <details className="backup-books">
      <summary>{texts.showBooks}</summary>
      <ul>
        {books.map(({ name, title, isHere, hasOriginal }, index) => (
          <li key={index}>
            <span>{displayName(title ?? name.replace(/\.pdf$/i, ''))}</span>
            <span className="backup-muted">{hasOriginal ? isHere ? texts.isHere : texts.isNew : texts.noOriginal}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}
