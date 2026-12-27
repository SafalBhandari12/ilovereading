import { useEffect, useRef, useState } from 'react';
import { ActionButton } from '../action-button';
import type { Holdings } from '../storage/backup-library';
import { startBackup } from './backup-work';
import { texts } from './texts';

/** The second step before a library is replaced. */
export function ReplaceDialog({ here, onClose, onConfirm }: { here: Holdings; onClose: () => void; onConfirm: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [isSure, setIsSure] = useState(false);
  useEffect(() => {
    const element = dialog.current;
    const before = document.activeElement;
    element?.showModal();
    return () => {
      element?.close();
      if (before instanceof HTMLElement && before.isConnected) before.focus();
    };
  }, []);
  return (
    <dialog
      ref={dialog} className="backup-dialog" aria-labelledby="replace-title" aria-describedby="replace-text"
      onCancel={(event) => { event.preventDefault(); onClose(); }}
    >
      <h3 id="replace-title">{texts.confirmTitle}</h3>
      <p id="replace-text">{texts.confirmText(here)}</p>
      <p>{texts.confirmAdvice}</p>
      <label className="backup-choice">
        <input type="checkbox" checked={isSure} onChange={({ target }) => setIsSure(target.checked)} />
        <span>{texts.confirmHow}</span>
      </label>
      <div className="controls">
        <button type="button" onClick={() => {
          onClose();
          void startBackup(true);
        }}>{texts.saveFirst}</button>
        <ActionButton className="danger" disabled={!isSure} onClick={onConfirm}>{texts.confirm}</ActionButton>
        <button type="button" onClick={onClose}>{texts.notNow}</button>
      </div>
    </dialog>
  );
}
