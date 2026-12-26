import type { ReactNode } from 'react';
import type { PageProgress } from '../storage/read-pages';
import { plural } from '../storage/format';
import type { Preparation } from './use-book-text';

function progressText({ pageIndex, pageCount, step }: PageProgress) {
  const page = `Page ${pageIndex + 1} of ${pageCount}`;
  if (step === 'scan') return `${page} is a scan. Reading its text…`;
  if (step === 'picture') return `${page} has a picture. Looking for text in it…`;
  return `Preparing the text. ${page}…`;
}

/** What a screen reader is told. It leaves out the page numbers, which would interrupt all the time. */
function announcement(preparation: Preparation, hasText: boolean) {
  switch (preparation.phase) {
    case 'reading': return hasText ? 'The text of this book is being improved.' : 'The text is being prepared. You can read the original pages meanwhile.';
    case 'arranging': return 'Arranging the text…';
    case 'waiting': return 'Another tab is preparing the text of this book. You can go on reading here.';
    case 'stopped': return 'Stopped. The pages read so far are kept.';
    case 'done': return hasText ? 'The text is ready.' : '';
    default: return '';
  }
}

/** How the text of the open book is coming along, above the pages. */
export function PreparationStrip({ preparation, hasText, hasNewer, isOriginal, failedPages, onStop, onStart, onShowNewer }: {
  preparation: Preparation;
  hasText: boolean;
  hasNewer: boolean;
  isOriginal: boolean;
  failedPages: number;
  onStop: () => void;
  onStart: (retry: boolean) => void;
  onShowNewer: () => void;
}) {
  const { phase } = preparation;
  const spoken = announcement(preparation, hasText);
  let content: ReactNode = null;
  if (phase === 'reading') {
    const { progress } = preparation;
    content = (
      <>
        <p>{progress ? progressText(progress) : 'Preparing the text…'}</p>
        <progress value={progress?.done} max={progress?.total ?? 1} aria-label="Pages read" />
        <button type="button" onClick={onStop}>Stop</button>
      </>
    );
  } else if (phase === 'waiting' || phase === 'arranging') {
    content = <p>{spoken}</p>;
  } else if (phase === 'stopped') {
    content = <><p>{spoken}</p><button type="button" onClick={() => onStart(false)}>Continue</button></>;
  } else if (phase === 'failed') {
    content = <><p role="alert">{preparation.message}</p><button type="button" onClick={() => onStart(true)}>Try again</button></>;
  } else if (hasNewer) {
    content = <><p>A better version of the text is ready.</p><button type="button" onClick={onShowNewer}>Show it</button></>;
  } else if (failedPages > 0) {
    content = (
      <>
        <p>{plural(failedPages, 'page')} could not be read. The original {failedPages === 1 ? 'page shows' : 'pages show'} what is missing.</p>
        <button type="button" onClick={() => onStart(true)}>Read {failedPages === 1 ? 'it' : 'them'} again</button>
      </>
    );
  } else if (isOriginal && hasText && phase === 'done') {
    content = <p>The text is ready. Choose “Read as a book” to see it.</p>;
  }
  return (
    <>
      <p role="status" className="reflow-hidden">{hasNewer ? 'A better version of the text is ready.' : spoken}</p>
      {content && <div className="reflow-strip">{content}</div>}
    </>
  );
}
