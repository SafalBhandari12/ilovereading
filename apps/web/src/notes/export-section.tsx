import { useState } from 'react';
import { currentTimeZone, dayOf } from '../progress/days';
import { exportName, notesAsJson, notesAsMarkdown } from './export-notes';
import type { NotesOfBook } from './export-notes';
import { startDownload } from './start-download';
import { texts } from './texts';

/** `title` names the file. Null means all books. */
export function ExportSection({ title, about, load }: { title: string | null; about: string; load: () => Promise<readonly NotesOfBook[]> | readonly NotesOfBook[] }) {
  const [message, setMessage] = useState('');
  const run = async (kind: 'md' | 'json') => {
    setMessage('');
    try {
      const now = Date.now();
      const day = dayOf(now, currentTimeZone());
      const books = await load();
      const name = exportName(title, day, kind);
      if (kind === 'md') startDownload(name, notesAsMarkdown(books, day), 'text/markdown');
      else startDownload(name, notesAsJson(books, now), 'application/json');
      setMessage(texts.exportStarted);
    } catch {
      setMessage(texts.exportFailed);
    }
  };
  return (
    <details className="notes-export">
      <summary>{texts.exportTitle}</summary>
      <p className="notes-hint">{about}</p>
      <div className="notes-buttons">
        <button type="button" onClick={() => void run('md')}>{texts.asMarkdown}</button>
        <button type="button" onClick={() => void run('json')}>{texts.asJson}</button>
      </div>
      <p role="status">{message}</p>
    </details>
  );
}
