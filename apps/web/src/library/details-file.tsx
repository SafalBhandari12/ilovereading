import { useEffect, useRef, useState } from 'react';
import { ActionButton } from '../action-button';
import { displayName } from '../file-name';
import { formatPages } from '../reflow/coverage-notes';
import { startCheck } from '../storage/activity';
import type { Activity } from '../storage/activity';
import { isUpToDate } from '../storage/book-pages';
import { explain, toStorageError } from '../storage/errors';
import { readOriginal } from '../storage/export-original';
import { formatBytes, formatCount } from '../storage/format';
import type { StoredBook } from '../storage/library-db';
import type { BookHealth } from '../storage/recover';
import { readTextQuality } from '../storage/text-quality';
import type { TextQuality } from '../storage/text-quality';
import { prepareNow } from './background-work';
import type { Background } from './background-work';
import { textStateOf } from './book-state';
import { FileButton, pdfTypes } from './file-button';
import { addFiles } from './import-queue';
import { say, sayProblem } from './notice';
import { texts } from './texts';
import type { ShelfBook } from './use-library';

export function TextSection({ book: { id, book, title }, background, isThere }: { book: ShelfBook; background: Background; isThere: boolean }) {
  const [quality, setQuality] = useState<TextQuality | 'looking' | null>(null);
  const looking = useRef<AbortController>(undefined);
  const state = textStateOf(book, title, background);
  const { failedPages, savedPages } = book.text;
  const isMine = background.work?.bookId === id;
  const canPrepare = isThere && book.problem === null && !isMine;
  useEffect(() => () => looking.current?.abort(), []);

  async function look() {
    looking.current = new AbortController();
    setQuality('looking');
    try {
      setQuality(await readTextQuality(id, looking.current.signal));
    } catch (error) {
      if (looking.current.signal.aborted) return;
      setQuality(null);
      sayProblem(explain(toStorageError(error).code, title));
    }
  }

  return (
    <section aria-labelledby="library-text">
      <h3 id="library-text">{texts.textTitle}</h3>
      <p role="status">{state.kind === 'working' ? texts.text.workingShort : state.words}</p>
      {state.kind === 'working' && (
        <p className="library-text-progress">
          <progress aria-label={texts.textTitle} value={background.work?.done} max={background.work?.total} />
          <span className="library-muted">{state.words}</span>
        </p>
      )}
      {failedPages.length > 0 && <p>{texts.problemPages(formatPages(failedPages))}</p>}
      {quality === 'looking' && <p className="library-muted">{texts.looking}</p>}
      {quality && quality !== 'looking' && (
        <div role="status">
          {quality.recognized > 0 && <p>{texts.scanned(quality.recognized)}</p>}
          {quality.doubtful.length > 0 && <p>{texts.toCheck(formatPages(quality.doubtful))}</p>}
          {quality.doubtful.length === 0 && failedPages.length === 0 && <p>{texts.noProblems}</p>}
        </div>
      )}
      <div className="controls">
        {canPrepare && failedPages.length > 0 && (
          <button type="button" onClick={() => { prepareNow(id); say(texts.readAgainSoon); }}>{texts.readAgain}</button>
        )}
        {canPrepare && failedPages.length === 0 && !isUpToDate(book) && (
          <button type="button" onClick={() => prepareNow(id)}>{texts.prepareNow}</button>
        )}
        {savedPages > 0 && !quality && <button type="button" onClick={() => void look()}>{texts.lookAtPages}</button>}
      </div>
    </section>
  );
}

const day = (time: number) => new Date(time).toLocaleDateString(undefined, { dateStyle: 'medium' });

/** The browser decides where the file goes and may still refuse, so nothing here says that it was saved. */
function useExport({ book, title }: { book: StoredBook; title: string }) {
  const [isReading, setIsReading] = useState(false);
  const running = useRef<AbortController>(undefined);
  useEffect(() => () => running.current?.abort(), []);
  async function start() {
    const stop = new AbortController();
    running.current = stop;
    setIsReading(true);
    try {
      const url = URL.createObjectURL(await readOriginal(book, stop.signal));
      const link = document.createElement('a');
      link.href = url;
      link.download = displayName(book.name).replace(/(\.pdf)?$/i, '.pdf');
      link.click();
      // The download reads from this address for a while.
      window.setTimeout(() => URL.revokeObjectURL(url), 10 * 60_000);
      say(texts.exportStarted);
    } catch (error) {
      if (!stop.signal.aborted) sayProblem(explain(toStorageError(error).code, title));
    }
    setIsReading(false);
  }
  return { isReading, start };
}

export function FileSection({ book: { book, title, details }, health, activity: { checking, message } }: {
  book: ShelfBook;
  health: BookHealth | undefined;
  activity: Activity;
}) {
  const { isReading, start } = useExport({ book, title });
  const isMissing = health === 'missing';
  const isDamaged = book.damaged || health === 'damaged';
  const name = displayName(book.name);
  const problem = isMissing ? explain('missing', name)
    : isDamaged ? explain('damaged', name)
      : book.problem === 'unreadable-pdf' ? explain('unreadable-pdf', name) : null;
  const newProblem = message?.tone === 'error' && message.bookId === book.id ? message.text : null;
  const lastOpened = details?.lastOpenedAt;
  return (
    <section aria-labelledby="library-file">
      <h3 id="library-file" tabIndex={-1}>{texts.file}</h3>
      {(newProblem ?? problem) && (
        <div className="library-problem">
          <p role={newProblem ? 'alert' : undefined}>{newProblem ?? problem}</p>
          <p>{texts.repairHint}</p>
          <FileButton accept={pdfTypes} label={texts.addOriginal} onFiles={addFiles}>{texts.addOriginal}</FileButton>
        </div>
      )}
      <dl>
        <div><dt>{texts.fileName}</dt><dd>{name}</dd></div>
        <div><dt>{texts.size}</dt><dd>{formatBytes(book.size)}</dd></div>
        <div><dt>{texts.pages}</dt><dd>{book.pageCount === null ? texts.pagesUnknown : formatCount(book.pageCount)}</dd></div>
        <div><dt>{texts.addedOn}</dt><dd>{day(book.addedAt)}</dd></div>
        <div><dt>{texts.lastRead}</dt><dd>{lastOpened ? day(lastOpened) : texts.never}</dd></div>
      </dl>
      <div className="controls">
        {!isMissing && <ActionButton disabled={checking !== null} aria-describedby="library-check-hint" onClick={() => void startCheck(book)}>{texts.checkFile}</ActionButton>}
        {!isMissing && !isDamaged && <ActionButton disabled={isReading} onClick={() => void start()}>{isReading ? texts.exporting : texts.export}</ActionButton>}
      </div>
      {!isMissing && <p id="library-check-hint" className="library-muted">{texts.checkHint}</p>}
    </section>
  );
}
