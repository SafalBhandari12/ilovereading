import { useEffect, useRef, useState } from 'react';
import { ActionButton } from '../action-button';
import type { ReaderMessage } from './reader-hooks';
import { readerTexts as texts } from './reader-texts';

const undoTime = 8000;

/**
 * What the reader says at the bottom. `onEnd` takes the message away, `onDismiss` also gives the focus back. A way back stays a
 * while, and as long as it is pointed at or has the focus.
 */
export function ReaderToast({ message, onEnd, onDismiss }: { message: ReaderMessage | null; onEnd: () => void; onDismiss: () => void }) {
  const [isHeld, setIsHeld] = useState(false);
  const [isBusy, setIsBusy] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const undo = message?.undo;
  const isTimed = undo !== undefined && message?.kind !== 'problem';
  const end = useRef(onEnd);
  end.current = onEnd;

  // A keyboard is sent to the way back, which waits for it. A pointer goes on in the book.
  useEffect(() => {
    setIsHeld(false);
    if (undo?.isKeyboard) button.current?.focus();
  }, [undo]);
  useEffect(() => {
    if (!isTimed || isHeld || isBusy) return;
    const timer = window.setTimeout(() => end.current(), undoTime);
    return () => window.clearTimeout(timer);
  }, [message, isTimed, isHeld, isBusy]);

  return (
    <div
      className="reflow-toast" data-kind={message?.kind ?? 'quiet'}
      onPointerEnter={() => setIsHeld(true)} onPointerLeave={() => setIsHeld(false)} onFocus={() => setIsHeld(true)} onBlur={() => setIsHeld(false)}
    >
      <p role="status" className="reflow-message">{message?.text}</p>
      {undo && (
        <ActionButton
          ref={button} className="reflow-link" disabled={isBusy}
          onClick={() => {
            setIsBusy(true);
            void undo.run().finally(() => setIsBusy(false));
          }}
        >
          {texts.undo}
        </ActionButton>
      )}
      {(undo || message?.kind === 'problem') && <button type="button" className="reflow-link" onClick={onDismiss}>{texts.dismiss}</button>}
    </div>
  );
}
