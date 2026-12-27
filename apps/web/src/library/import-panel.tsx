import { useRef } from 'react';
import { ActionButton } from '../action-button';
import { displayName } from '../file-name';
import { readOnce } from '../go-to';
import { useKeepFocus } from '../keep-focus';
import { maxPdfBytes } from '../pdf-source';
import { bookHash } from '../route';
import { Icon } from '../shell/icons';
import { explain } from '../storage/errors';
import type { StorageErrorCode } from '../storage/errors';
import { cancelAll, cancelImport, clearFinished, dismissImport, retryImport, useImportQueue } from './import-queue';
import type { ImportItem, ImportState } from './import-queue';
import { texts } from './texts';

/** Failures that say something about the storage and nothing about the PDF. */
const storageFailures: readonly StorageErrorCode[] = ['quota', 'copy-mismatch', 'blocked', 'newer', 'unavailable', 'io'];

/** The same file fails in the same way again. */
const hopeless: readonly StorageErrorCode[] = ['empty', 'not-pdf'];

function stateWords(state: ImportState, name: string) {
  switch (state.step) {
    case 'waiting': return texts.waiting;
    case 'stored': {
      const storedAs = displayName(state.storedAs);
      return state.outcome === 'duplicate' && storedAs !== name ? texts.duplicateOf(storedAs) : texts[state.outcome];
    }
    case 'failed': return explain(state.code, name);
    case 'cancelled': return '';
    case 'working': {
      const { progress, isStopping } = state;
      if (isStopping) return texts.stopping;
      if (!progress) return texts.starting;
      if (progress.phase === 'comparing') return texts.comparing;
      return texts[progress.phase](progress.bytes, progress.total);
    }
  }
}

function announcement({ name, state }: ImportItem) {
  const shown = displayName(name);
  if (state.step === 'cancelled') return texts.saidCancelled(shown);
  if (state.step !== 'stored') return '';
  if (state.outcome === 'duplicate') return texts.saidDuplicate(displayName(state.storedAs));
  return { added: texts.saidAdded, repaired: texts.saidRepaired }[state.outcome](shown);
}

const isDone = ({ state }: ImportItem) => state.step === 'stored' || state.step === 'failed';

/** The files being added, each with its own progress and its own way out. */
export function ImportPanel() {
  const { items, latest } = useImportQueue();
  const panel = useRef<HTMLElement>(null);
  useKeepFocus(panel);
  const done = items.filter(isDone).length;
  const failed = items.filter(({ state }) => state.step === 'failed').length;
  const isBusy = done < items.length;
  // What needs a decision comes first. Everything else keeps its order.
  const sorted = [...items].sort((a, b) => Number(b.state.step === 'failed') - Number(a.state.step === 'failed'));
  return (
    <>
      <p role="status" className={latest?.state.step === 'cancelled' ? 'library-muted' : 'visually-hidden'}>{latest && announcement(latest)}</p>
      {latest?.state.step === 'failed' && <p role="alert" className="visually-hidden">{explain(latest.state.code, displayName(latest.name))}</p>}
      {items.length > 0 && (
        <section ref={panel} className="library-queue" aria-labelledby="library-queue">
          <header>
            <h2 id="library-queue" tabIndex={-1}>{isBusy ? texts.queueTitle : texts.queueDoneTitle}</h2>
            <p>{texts.queueSummary(done, items.length)}{failed > 0 && `, ${texts.queueFailed(failed)}`}</p>
            <button type="button" onClick={isBusy ? cancelAll : clearFinished}>{isBusy ? texts.cancelAll : texts.clear}</button>
          </header>
          <ul>{sorted.map((item) => <ImportRow key={item.key} item={item} />)}</ul>
        </section>
      )}
    </>
  );
}

function ImportRow({ item }: { item: ImportItem }) {
  const { key, name, size, state } = item;
  const shown = displayName(name);
  const { step } = state;
  const progress = step === 'working' ? state.progress : null;
  return (
    <li data-step={step}>
      <span className="library-queue-mark" aria-hidden="true">
        {step === 'stored' && <Icon name="check" />}
        {step === 'failed' && <Icon name="warning" />}
      </span>
      <div>
        <h3 tabIndex={-1}>{shown}</h3>
        <p>{stateWords(state, shown)}</p>
        {step === 'working' && <progress aria-label={texts.progressOf(shown)} max={progress?.total ?? 1} value={progress?.bytes} />}
      </div>
      <div className="library-queue-actions">
        {step === 'stored' && <a className="button" href={bookHash(state.bookId)} aria-label={texts.openAdded(shown)}>{texts.open}</a>}
        {step === 'failed' && storageFailures.includes(state.code) && size <= maxPdfBytes && (
          <button type="button" onClick={() => readOnce(state.file)}>{texts.readWithoutStoring}</button>
        )}
        {step === 'failed' && !hopeless.includes(state.code) && <button type="button" aria-label={texts.retryImport(shown)} onClick={() => retryImport(item)}>{texts.retry}</button>}
        {step === 'failed' && (
          <button type="button" className="library-icon-button" aria-label={texts.dismissImport(shown)} onClick={() => dismissImport(key)}><Icon name="close" /></button>
        )}
        {(step === 'waiting' || step === 'working') && (
          <ActionButton disabled={step === 'working' && state.isStopping} aria-label={texts.cancelImport(shown)} onClick={() => cancelImport(key)}>{texts.cancel}</ActionButton>
        )}
      </div>
    </li>
  );
}
