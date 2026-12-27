import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { FileProblem } from './file-kinds';
import type { SceneFileStore } from './file-store';
import { addOwnFile, canAdd, removeOwnFile } from './own-files';
import type { ChangeState } from './own-files';
import { maxFilesPerKind, presetsUsing } from './settings';
import type { OwnFile, SceneState } from './settings';

const words = {
  picture: { add: 'Add your own picture', accept: 'image/jpeg,image/png,image/webp,image/avif', hint: 'JPEG, PNG, WebP or AVIF. A smaller copy is kept on this device.' },
  sound: { add: 'Add your own sound', accept: 'audio/*,.mp3,.m4a,.wav,.ogg,.opus,.flac', hint: 'MP3, M4A, WAV, OGG or FLAC, up to 5 minutes. It is kept on this device.' },
} as const;

/** Adding and removing files of the user. */
export function OwnFiles({ kind, state, store, onChange }: {
  kind: OwnFile['kind'];
  state: SceneState;
  store: SceneFileStore;
  onChange: ChangeState;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; isProblem: boolean }>();
  const isShown = useRef(true);
  useEffect(() => { isShown.current = true; return () => { isShown.current = false; }; }, []);
  const files = state.files.filter((file) => file.kind === kind);
  const isFull = !canAdd(state, kind);

  async function run(work: () => Promise<string>) {
    setIsBusy(true);
    setMessage({ text: 'Working on the file…', isProblem: false });
    let next: { text: string; isProblem: boolean };
    try {
      next = { text: await work(), isProblem: false };
    } catch (cause) {
      next = { text: cause instanceof FileProblem ? cause.message : 'This file could not be opened.', isProblem: true };
    }
    if (!isShown.current) return;
    setIsBusy(false);
    setMessage(next);
  }

  function add(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (file) void run(async () => `“${(await addOwnFile(file, kind, store, onChange)).name}” was added and chosen.`);
  }

  function remove(file: OwnFile) {
    const used = presetsUsing(state, file.id).length;
    // The pressed button goes away together with the file.
    input.current?.focus();
    void run(async () => {
      await removeOwnFile(file.id, store, onChange);
      return `“${file.name}” was removed.${used > 0 ? ` ${used === 1 ? 'One preset' : `${used} presets`} used it and now ${used === 1 ? 'has' : 'have'} no ${kind}.` : ''}`;
    });
  }

  return (
    <div className="scene-files">
      <label className="scene-add" data-disabled={isFull || isBusy || undefined}>
        <input ref={input} type="file" accept={words[kind].accept} disabled={isFull} aria-disabled={isBusy || undefined} onClick={(event) => { if (isBusy) event.preventDefault(); }} onChange={add} />
        <span>{words[kind].add}</span>
      </label>
      <p className="scene-hint">{isFull ? `You have ${maxFilesPerKind} files here, which is the limit. Remove one to add another.` : words[kind].hint}</p>
      <p role={message?.isProblem ? 'alert' : 'status'} className="scene-message" data-problem={message?.isProblem || undefined}>{message?.text}</p>
      {files.length > 0 && (
        <ul>
          {files.map((file) => (
            <li key={file.id}>
              <span>{file.name}</span>
              <button type="button" aria-label={`Remove ${file.name}`} disabled={isBusy} onClick={() => remove(file)}>Remove</button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
