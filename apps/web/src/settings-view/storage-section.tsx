import { useEffect, useState } from 'react';
import { ActionButton } from '../action-button';
import { getIndexing, updateAllSearchIndexes } from '../search/update-index';
import { onAnyChange } from '../storage/changes';
import { formatBytes } from '../storage/format';
import { readJournal } from '../storage/journal';
import { isKeptByBrowser, requestKeeping } from '../storage/persistence';
import { deleteIndexes } from '../storage/search-records';
import { Section } from './section';
import { texts } from './texts';

type Use = { used: number; quota: number; books: number; bookBytes: number };

async function measure(): Promise<Use | null> {
  const [{ usage, quota }, { books }] = await Promise.all([navigator.storage.estimate(), readJournal()]);
  if (usage === undefined || quota === undefined) return null;
  return { used: usage, quota, books: books.length, bookBytes: books.reduce((sum, { size }) => sum + size, 0) };
}

export function StorageSection() {
  const [use, setUse] = useState<Use | null>();
  const [revision, setRevision] = useState(0);

  useEffect(() => onAnyChange(({ kind }) => { if (kind === 'library') setRevision((count) => count + 1); }), []);
  useEffect(() => {
    let isActive = true;
    measure().then((found) => { if (isActive) setUse(found); }, () => { if (isActive) setUse(null); });
    return () => { isActive = false; };
  }, [revision]);

  return (
    <Section id="storage" title={texts.storage}>
      {use === null && <p>{texts.storageUnknown}</p>}
      {use && <Parts use={use} />}
      <Keeping />
      <SearchIndex onDone={() => setRevision((count) => count + 1)} />
    </Section>
  );
}

function Parts({ use: { used, quota, books, bookBytes } }: { use: Use }) {
  // The browser only estimates, so the books alone can come out larger than everything together.
  const rest = Math.max(0, used - bookBytes);
  const share = (bytes: number) => `${(bytes / Math.max(1, bookBytes + rest)) * 100}%`;
  return (
    <>
      <p>{texts.storageUsed(used, quota)}</p>
      <div className="settings-bar" aria-hidden="true"><span data-part="books" style={{ inlineSize: share(bookBytes) }} /><span data-part="rest" style={{ inlineSize: share(rest) }} /></div>
      <dl className="settings-parts" aria-label={texts.storageParts}>
        <div><dt data-part="books">{texts.storageBooks(books)}</dt><dd>{formatBytes(bookBytes)}</dd></div>
        <div><dt data-part="rest">{texts.storageRest}<small>{texts.storageRestHint}</small></dt><dd>{formatBytes(rest)}</dd></div>
      </dl>
    </>
  );
}

function Keeping() {
  const [isKept, setIsKept] = useState<boolean>();
  const [isRefused, setIsRefused] = useState(false);
  useEffect(() => { void isKeptByBrowser().then(setIsKept); }, []);
  if (isKept === undefined) return null;
  return (
    <>
      <p>{isKept ? texts.keptYes : texts.keptNo}</p>
      {!isKept && (
        <button type="button" onClick={() => void requestKeeping().then((isGranted) => { setIsKept(isGranted); setIsRefused(!isGranted); })}>{texts.askToKeep}</button>
      )}
      <p role="status">{isRefused && texts.keptRefused}</p>
    </>
  );
}

function SearchIndex({ onDone }: { onDone: () => void }) {
  const [phase, setPhase] = useState<'idle' | 'busy' | 'done' | 'failed'>('idle');

  async function rebuild() {
    setPhase('busy');
    try {
      await deleteIndexes();
      await updateAllSearchIndexes({ retry: true });
      setPhase(getIndexing().failed.size > 0 ? 'failed' : 'done');
    } catch {
      setPhase('failed');
    }
    onDone();
  }

  return (
    <>
      <h3>{texts.index}</h3>
      <p>{texts.indexHint}</p>
      <ActionButton disabled={phase === 'busy'} onClick={() => void rebuild()}>{phase === 'busy' ? texts.rebuilding : texts.rebuild}</ActionButton>
      <p role="status">{phase === 'done' && texts.rebuilt}</p>
      {phase === 'failed' && <p role="alert">{texts.rebuildFailed}</p>}
    </>
  );
}
