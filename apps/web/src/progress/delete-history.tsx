import { useEffect, useRef, useState } from 'react';
import { ActionButton } from '../action-button';
import { texts } from './texts';

/** Asks in place first, because this cannot be undone. */
export function DeleteHistory({ label, name, question, onDelete }: {
  label: string;
  /** What a screen reader says when `label` alone does not tell which one. */
  name?: string;
  question: string;
  /** Resolves to whether it was deleted. */
  onDelete: () => Promise<boolean>;
}) {
  const [state, setState] = useState<'idle' | 'asking' | 'deleting'>('idle');
  const cancel = useRef<HTMLButtonElement>(null);
  const start = useRef<HTMLButtonElement>(null);
  const wasAsking = useRef(false);

  useEffect(() => {
    if (state === 'asking') cancel.current?.focus();
    if (state === 'idle' && wasAsking.current) start.current?.focus();
    wasAsking.current = state !== 'idle';
  }, [state]);

  if (state === 'idle') return <button ref={start} type="button" className="danger" aria-label={name} onClick={() => setState('asking')}>{label}</button>;
  return (
    <div className="stats-confirm" role="group" aria-label={name ?? label} onKeyDown={(event) => { if (event.key === 'Escape') setState('idle'); }}>
      <p>{question}</p>
      <div className="stats-buttons">
        <ActionButton
          className="danger primary" disabled={state === 'deleting'}
          onClick={() => {
            setState('deleting');
            void onDelete().then(() => setState('idle'));
          }}
        >
          {texts.confirm}
        </ActionButton>
        <button ref={cancel} type="button" onClick={() => setState('idle')}>{texts.cancel}</button>
      </div>
    </div>
  );
}
