import { useState } from 'react';
import { FileButton, pdfTypes } from '../library/file-button';
import { addFiles, useImportQueue } from '../library/import-queue';
import type { ImportItem } from '../library/import-queue';
import { addSample, samples } from '../library/samples';
import { Icon } from '../shell/icons';
import { texts } from './texts';

const words = texts.add;

function saysOf(added: readonly ImportItem[]) {
  if (added.length === 0) return '';
  if (added.some(({ state }) => state.step === 'waiting' || state.step === 'working')) return words.adding;
  return added.some(({ state }) => state.step === 'failed') ? words.failed : words.added;
}

/** Not a demo: this really adds a book. */
export function AddDemo() {
  const { items } = useImportQueue();
  // Only what is added from here on.
  const [before] = useState(() => new Set(items.map(({ key }) => key)));
  const [isMissing, setIsMissing] = useState(false);
  const says = saysOf(items.filter(({ key }) => !before.has(key)));
  return (
    <div className="tour-add">
      <span className="tour-books" aria-hidden="true"><span /><span /><span /></span>
      <FileButton accept={pdfTypes} multiple className="primary" label={words.choose} onFiles={addFiles}><Icon name="add" />{words.choose}</FileButton>
      <p>{words.or}</p>
      <div className="controls">
        {samples.map((sample) => (
          <button key={sample.url} type="button" onClick={() => { void addSample(sample).then((isAdded) => setIsMissing(!isAdded)); }}>{sample.label}</button>
        ))}
      </div>
      <p role="status">{isMissing ? words.missing : says}</p>
    </div>
  );
}
