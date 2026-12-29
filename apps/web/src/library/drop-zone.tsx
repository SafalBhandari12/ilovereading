import { useEffect, useState } from 'react';
import { Icon } from '../shell/icons';
import { addFiles } from './import-queue';
import { texts } from './texts';

const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files') ?? false;

/** Folders look like empty files, so they are left out. */
function droppedFiles({ dataTransfer }: DragEvent): File[] {
  return [...dataTransfer?.items ?? []].flatMap((item) => {
    const file = item.kind === 'file' && !item.webkitGetAsEntry()?.isDirectory ? item.getAsFile() : null;
    return file ? [file] : [];
  });
}

/** Takes files dropped anywhere on the window while the library is shown. */
export function DropZone() {
  const [isOver, setIsOver] = useState(false);
  useEffect(() => {
    // Moving over a child leaves the parent first, so entries are counted.
    let depth = 0;
    const stop = new AbortController();
    const { signal } = stop;
    window.addEventListener('dragenter', (event) => {
      if (!hasFiles(event)) return;
      depth += 1;
      setIsOver(true);
    }, { signal });
    window.addEventListener('dragleave', (event) => {
      if (!hasFiles(event)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setIsOver(false);
    }, { signal });
    window.addEventListener('dragover', (event) => {
      if (hasFiles(event)) event.preventDefault();
    }, { signal });
    window.addEventListener('drop', (event) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      depth = 0;
      setIsOver(false);
      const files = droppedFiles(event);
      if (files.length > 0) addFiles(files);
    }, { signal });
    return () => stop.abort();
  }, []);
  return isOver && (
    <div className="library-drop" aria-hidden="true">
      <div><Icon name="drop" /><strong>{texts.dropHere}</strong><span>{texts.dropHint}</span></div>
    </div>
  );
}
