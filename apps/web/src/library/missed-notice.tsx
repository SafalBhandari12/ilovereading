import { useEffect } from 'react';
import { displayName } from '../file-name';
import type { Recovery } from '../storage/recover';
import { FileButton, pdfTypes } from './file-button';
import { addFiles } from './import-queue';
import { dismissMissedFiles, lookForMissedFiles, useMissedFiles } from './missed-files';
import { texts } from './texts';

const maxShown = 8;

/** Says once which files were not added because the app was closed. Only a person can open them again. */
export function MissedNotice({ recovery, onDone }: { recovery: Recovery; onDone: () => void }) {
  const names = useMissedFiles();
  useEffect(() => { void lookForMissedFiles(recovery); }, [recovery]);
  if (names.length === 0) return null;
  const more = names.length - maxShown;
  return (
    <div className="storage-notice library-missed">
      <div role="status">
        <p>{texts.missed(names.length)}</p>
        <ul>
          {names.slice(0, maxShown).map((name, index) => <li key={index}>{displayName(name)}</li>)}
          {more > 0 && <li>{texts.missedMore(more)}</li>}
        </ul>
      </div>
      <div className="controls">
        <FileButton accept={pdfTypes} multiple label={texts.chooseAgain} onFiles={(files) => { addFiles(files); onDone(); }}>{texts.chooseAgain}</FileButton>
        <button type="button" onClick={() => { dismissMissedFiles(); onDone(); }}>{texts.dismiss}</button>
      </div>
    </div>
  );
}
