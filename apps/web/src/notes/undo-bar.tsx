import { useState } from 'react';
import { ActionButton } from '../action-button';
import { texts } from './texts';
import type { Undo } from './use-undo';

export function UndoBar({ undo: { offer, close, pause, resume } }: { undo: Undo }) {
  const [isBusy, setIsBusy] = useState(false);
  return (
    <div className="notes-undo" data-open={offer !== null || undefined} onPointerEnter={pause} onPointerLeave={resume} onFocus={pause} onBlur={resume}>
      <p role="status">{offer?.text}</p>
      {offer && (
        <div className="notes-buttons">
          {offer.undo && (
            <ActionButton
              className="notes-undo-button" disabled={isBusy}
              onClick={() => {
                setIsBusy(true);
                void offer.undo?.().finally(() => setIsBusy(false));
              }}
            >
              {texts.undo}
            </ActionButton>
          )}
          <button type="button" onClick={close}>{texts.dismiss}</button>
        </div>
      )}
    </div>
  );
}
