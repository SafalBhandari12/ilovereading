import { useEffect, useRef, useState } from 'react';
import { startDownload } from '../notes/start-download';
import { publicForm } from './message';
import type { FeedbackKind } from './message';
import { texts } from './texts';

type Props = {
  kind: FeedbackKind;
  /** What the message looks like now. */
  message: string;
  /** False while there is nothing to pass on. */
  isReady: boolean;
  /** The same, or null when it is not ready to be passed on. The form then says why. */
  compose: () => string | null;
};

/** The three ways out. None of them sends anything without a further step of the person who wrote it. */
export function PassOn({ kind, message, isReady, compose }: Props) {
  const [note, setNote] = useState('');
  const [isAsking, setIsAsking] = useState(false);
  const whole = useRef<HTMLTextAreaElement>(null);
  const details = useRef<HTMLDetailsElement>(null);
  const askButton = useRef<HTMLButtonElement>(null);

  // What was said about an earlier wording is not true for this one.
  useEffect(() => { setNote(''); }, [message]);
  // Without a message there is nothing to warn about, and a new one has to be asked about again.
  useEffect(() => { if (!isReady) setIsAsking(false); }, [isReady]);

  async function copy() {
    const text = compose();
    if (text === null) return;
    try {
      await navigator.clipboard.writeText(text);
      setNote(texts.copied);
    } catch {
      if (details.current) details.current.open = true;
      whole.current?.select();
      setNote(texts.notCopied);
    }
  }

  function save() {
    const text = compose();
    if (text === null) return;
    startDownload(texts.fileName, `${text}\n`, 'text/plain');
    setNote(texts.saved);
  }

  function stopAsking() {
    setIsAsking(false);
    askButton.current?.focus();
  }

  return (
    <div className="feedback-pass">
      <h3>{texts.passOn}</h3>
      <details ref={details}>
        <summary>{texts.whole}</summary>
        <textarea ref={whole} className="feedback-code" aria-label={texts.wholeLabel} readOnly rows={12} value={message} />
      </details>
      <div className="controls">
        <button type="button" className="primary" onClick={() => void copy()}>{texts.copy}</button>
        <button type="button" onClick={save}>{texts.save}</button>
        <button
          ref={askButton} type="button" aria-expanded={isAsking}
          onClick={() => { if (isAsking) stopAsking(); else if (compose() !== null) { setNote(''); setIsAsking(true); } }}
        >
          {texts.goPublic}
        </button>
      </div>
      {isAsking && isReady && <PublicWarning {...publicForm(kind, message)} onCancel={stopAsking} onOpen={() => setNote(texts.opened)} />}
      <p role="status">{note}</p>
    </div>
  );
}

type WarningProps = { address: string; isFilled: boolean; onOpen: () => void; onCancel: () => void };

function PublicWarning({ address, isFilled, onOpen, onCancel }: WarningProps) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <div className="feedback-warning" role="group" aria-labelledby="feedback-public">
      <h4 id="feedback-public" ref={heading} tabIndex={-1}>{texts.publicTitle}</h4>
      <p>{texts.publicText}</p>
      <p>{isFilled ? texts.publicFilled : texts.publicLong}</p>
      <div className="controls">
        {/* A link, so that only the click of a person opens it. The page there learns nothing about this one. */}
        <a className="button" href={address} target="_blank" rel="noopener noreferrer" onClick={onOpen}>{texts.openForm}</a>
        <button type="button" onClick={onCancel}>{texts.cancel}</button>
      </div>
    </div>
  );
}
