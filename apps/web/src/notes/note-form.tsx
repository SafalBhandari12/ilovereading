import { useEffect, useId, useRef, useState } from 'react';
import { ActionButton } from '../action-button';
import { useLiveField } from '../live-field';
import { explainUnsaved, toStorageError } from '../storage/errors';
import type { HighlightColor } from '../storage/reading';
import { ColorChoice } from './color-choice';
import { shorten } from './note-items';
import './notes.css';
import { texts } from './texts';
import { useNoteDraft } from './use-note-draft';
import type { DraftTarget, NoteContent } from './use-note-draft';

const trimmed = (text: string) => text.trim();

/**
 * Writes or changes a note. `note` and `color` are those that are stored now, so pass the newest ones: what
 * the reader did not change follows them. `onSave` resolves when the note is on disk and closes the form.
 * `change` is only what the reader changed, or null, so that nothing from another tab is undone. Pass
 * `draft` so that unfinished text outlives the form, and the tab as well when the book is stored. `onLeft` runs
 * when the form is closed around such text. A bookmark has no `color`. Another note needs another `key`.
 */
export function NoteForm({ quote, words = quote, note = '', color, draft, onSave, onCancel, onLeft }: {
  quote: string;
  /** What is shown of the quote, when that is not all of it. */
  words?: string;
  note?: string | undefined;
  color?: HighlightColor | null;
  draft?: DraftTarget | undefined;
  onSave: (value: NoteContent, change: Partial<NoteContent> | null) => Promise<void>;
  onCancel: () => void;
  onLeft?: ((isKept: boolean) => void) | undefined;
}) {
  const id = useId();
  const text = useLiveField<string>(note, trimmed);
  const chosen = useLiveField<HighlightColor>(color ?? 'yellow');
  const [isBack, setIsBack] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isAsking, setIsAsking] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const isWritten = text.isChanged;
  const hasColor = color !== null && color !== undefined;

  const { state, others, drop, settle } = useNoteDraft(draft, quote, isWritten ? {
    note: text.value, color: chosen.value, base: { note: text.base, color: chosen.base },
  } : null, { note, color: color ?? 'yellow' }, (found) => {
    if (isWritten || trimmed(found.note) === trimmed(note)) return;
    text.begin(found.note, found.base?.note);
    if (found.color !== found.base?.color) chosen.begin(found.color, found.base?.color);
    setIsBack(true);
  }, onLeft);
  const [other] = others;

  useEffect(() => {
    const field = box.current;
    field?.focus();
    field?.setSelectionRange(field.value.length, field.value.length);
  }, []);

  const save = async () => {
    if (isSaving) return;
    setIsSaving(true);
    setProblem(null);
    try {
      const value = { note: trimmed(text.value), color: chosen.value };
      const change = { ...(isWritten && { note: value.note }), ...(hasColor && chosen.isChanged && { color: value.color }) };
      await settle(() => onSave(value, Object.keys(change).length > 0 ? change : null));
    } catch (error) {
      setProblem(texts.notSaved(explainUnsaved(toStorageError(error).code, texts.thisBook)));
      setIsSaving(false);
    }
  };
  const discard = () => {
    void settle(() => undefined);
    onCancel();
  };
  const cancel = () => (isWritten ? setIsAsking(true) : discard());
  const replaceWith = (next: string) => {
    text.begin(next);
    setIsBack(false);
    box.current?.focus();
  };

  return (
    <form
      className="notes-form"
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) void save();
        if (event.key !== 'Escape') return;
        // Only this form closes, not the panel around it.
        event.stopPropagation();
        if (isAsking) setIsAsking(false);
        else cancel();
      }}
    >
      {words && <blockquote dir="auto">{shorten(words, 280)}</blockquote>}
      {other && (
        <div className="notes-hint-box">
          <p>{texts.otherDraft(shorten(other.quote, 60))}</p>
          <p className="notes-hint" dir="auto">{shorten(other.note, 120)}</p>
          <div className="notes-buttons">
            <button
              type="button"
              onClick={() => {
                text.set(trimmed(text.value) ? `${text.value.trimEnd()}\n${other.note}` : other.note);
                drop(other);
                box.current?.focus();
              }}
            >
              {texts.takeDraft}
            </button>
            <button type="button" onClick={() => drop(other)}>{texts.dropDraft}</button>
          </div>
        </div>
      )}
      {isBack && (
        <div className="notes-hint-box">
          <p role="status">{texts.draftBack}</p>
          <button type="button" onClick={() => { chosen.begin(color ?? 'yellow'); replaceWith(note); }}>{note ? texts.useSaved : texts.startEmpty}</button>
        </div>
      )}
      {text.isOther && (
        <div className="notes-hint-box">
          <p role="status">{texts.changedElsewhere}</p>
          <button type="button" onClick={() => replaceWith(note)}>{texts.takeOther}</button>
        </div>
      )}
      <label htmlFor={`${id}-note`}>{texts.note}</label>
      <textarea ref={box} id={`${id}-note`} rows={4} dir="auto" value={text.value} onChange={(event) => text.set(event.target.value)} aria-describedby={`${id}-state`} />
      <p id={`${id}-state`} className="notes-hint">
        {isWritten && state === 'kept' && (typeof draft?.place === 'string' ? texts.draftKept : texts.draftHeld)}
        {isWritten && state === 'failed' && texts.draftFailed}
      </p>
      {hasColor && <ColorChoice name={`${id}-color`} value={chosen.value} onChange={chosen.set} />}
      {hasColor && chosen.isOther && <p role="status" className="notes-hint">{texts.colorElsewhere(texts.colors[color])}</p>}
      {problem && <p role="alert">{problem}</p>}
      {isAsking ? <Discard onDiscard={discard} onKeep={() => { setIsAsking(false); box.current?.focus(); }} /> : (
        <div className="notes-buttons">
          <ActionButton type="submit" className="primary" disabled={isSaving}>{isSaving ? texts.saving : texts.save}</ActionButton>
          <button type="button" onClick={cancel}>{texts.cancel}</button>
        </div>
      )}
    </form>
  );
}

function Discard({ onDiscard, onKeep }: { onDiscard: () => void; onKeep: () => void }) {
  const keep = useRef<HTMLButtonElement>(null);
  useEffect(() => { keep.current?.focus(); }, []);
  return (
    <div role="group" aria-label={texts.discardQuestion}>
      <p>{texts.discardQuestion}</p>
      <div className="notes-buttons">
        <button type="button" className="danger" onClick={onDiscard}>{texts.discard}</button>
        <button ref={keep} type="button" onClick={onKeep}>{texts.keepWriting}</button>
      </div>
    </div>
  );
}
