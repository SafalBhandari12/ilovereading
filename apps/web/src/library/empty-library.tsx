import { useState } from 'react';
import { Icon } from '../shell/icons';
import { FileButton, pdfTypes } from './file-button';
import { addFiles } from './import-queue';
import { addSample, samples } from './samples';
import { texts } from './texts';

/** The first thing a new reader sees. */
export function EmptyLibrary() {
  const [isMissing, setIsMissing] = useState(false);
  return (
    <section className="library-empty" aria-labelledby="library-empty">
      <span className="library-empty-books" aria-hidden="true"><span /><span /><span /></span>
      <h2 id="library-empty">{texts.emptyTitle}</h2>
      <p>{texts.emptyText}</p>
      <FileButton accept={pdfTypes} multiple className="primary" label={texts.add} onFiles={addFiles}><Icon name="add" />{texts.add}</FileButton>
      <p className="library-muted library-empty-drop">{texts.emptyDrop}</p>
      <h3>{texts.samplesTitle}</h3>
      <div className="controls">
        {samples.map((sample) => (
          <button key={sample.url} type="button" onClick={() => { void addSample(sample).then((isAdded) => setIsMissing(!isAdded)); }}>{sample.label}</button>
        ))}
      </div>
      {isMissing && <p role="alert">{texts.sampleMissing}</p>}
    </section>
  );
}
