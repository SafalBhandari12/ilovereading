import { useEffect, useId, useRef, useState } from 'react';
import { ActionButton } from '../action-button';
import type { TextBlock } from '../document/model';
import { useLiveField } from '../live-field';
import { explainUnsaved, toStorageError } from '../storage/errors';
import type { Correction } from '../storage/library-records';
import { cleanWording } from './correct-block';
import './corrections.css';
import { diffWords, joinChanges } from './text-diff';
import { texts } from './texts';
import { useUnfinished } from '../unfinished-text';

type Wording = { text: string; base: string };
type Question = 'discard' | 'restore';

/**
 * Edits the plain text of one passage. Every action resolves after it is on disk, or fails. With `onKeep`
 * the text outlives the form: `draft` is what was kept before, and `onLeft` runs when the form is closed
 * around text that is not saved. Another passage needs another `key`.
 */
export function CorrectionForm({ block, correction, draft, hasTitle = true, onSave, onUndo, onRestore, onCancel, onKeep, onLeft }: {
  /** The passage as it is shown now, with its correction. */
  block: TextBlock;
  correction?: Correction | null;
  /** False where a panel around the form already has a title. */
  hasTitle?: boolean;
  onSave: (text: string) => Promise<void>;
  onUndo: () => Promise<unknown>;
  onRestore: () => Promise<unknown>;
  onCancel: () => void;
  draft?: Wording | undefined;
  onKeep?: (draft: Wording | null) => Promise<void>;
  onLeft?: (isKept: boolean) => void;
}) {
  const id = useId();
  const current = correction?.text ?? block.text;
  const extracted = correction?.locator.quote.exact ?? block.text;
  const hasLines = block.lines !== undefined;
  const clean = (typed: string) => cleanWording(typed, hasLines);
  const [found] = useState(() => (draft && clean(draft.text) !== clean(current) ? draft : null));
  const [isBack, setIsBack] = useState(found !== null);
  const field = useLiveField<string>(current, clean, found);
  const { value: text, base, isChanged } = field;
  const [isBusy, setIsBusy] = useState(false);
  const [question, setQuestion] = useState<Question | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const box = useRef<HTMLTextAreaElement>(null);

  const wording = clean(text);
  const { state, settle } = useUnfinished({ content: isChanged && wording ? { text, base } : null, revision: current, keep: onKeep, onLeft });

  useEffect(() => { box.current?.focus(); }, []);

  const run = async (action: () => Promise<unknown>, failure: (reason: string) => string) => {
    setIsBusy(true);
    setProblem(null);
    try {
      await action();
    } catch (error) {
      setProblem(failure(explainUnsaved(toStorageError(error).code, texts.thisBook)));
    } finally {
      setIsBusy(false);
      setQuestion(null);
    }
  };
  const cancel = () => (isChanged ? setQuestion('discard') : onCancel());
  const discard = () => {
    void settle(() => undefined);
    onCancel();
  };
  const last = correction?.history.at(-1);
  const Heading = hasTitle ? 'h5' : 'h4';

  return (
    <form
      className="correction" {...(hasTitle ? { 'aria-labelledby': `${id}-title` } : { 'aria-label': texts.title })}
      onSubmit={(event) => {
        event.preventDefault();
        if (isChanged && wording && !isBusy) void run(() => settle(() => onSave(wording)), texts.notSaved);
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        // Only this form closes, not the panel around it.
        event.stopPropagation();
        if (question) setQuestion(null);
        // Like any other way out, unless the text would be lost.
        else if (onKeep && state !== 'failed') onCancel();
        else cancel();
      }}
    >
      {hasTitle && <h4 id={`${id}-title`}>{texts.title}</h4>}
      <p className="correction-hint">{texts.intro}</p>
      {isBack && (
        <div className="correction-note">
          <p role="status">{texts.draftBack}</p>
          <button
            type="button"
            onClick={() => {
              field.begin(current);
              setIsBack(false);
              box.current?.focus();
            }}
          >
            {texts.useSaved}
          </button>
        </div>
      )}
      {field.isOther && <p role="status" className="correction-note">{texts.changedElsewhere}</p>}

      <label htmlFor={`${id}-text`}>{texts.label}</label>
      <textarea
        ref={box} id={`${id}-text`} value={text} rows={6} aria-describedby={`${id}-hint ${id}-state`} dir="auto"
        onChange={(event) => field.set(event.target.value)}
      />
      <p id={`${id}-hint`} className="correction-hint">
        {hasLines ? texts.keepsLines : texts.oneParagraph}
        {block.inlineRegions?.length ? ` ${texts.hasPictures}` : ''}
      </p>

      <p id={`${id}-state`} className="correction-hint">
        {isChanged && state === 'kept' && texts.draftKept}
        {isChanged && state === 'failed' && texts.draftFailed}
      </p>

      <section aria-labelledby={`${id}-preview`}>
        <Heading id={`${id}-preview`}>{texts.preview}</Heading>
        {!wording && <p role="status">{texts.empty}</p>}
        {wording && <Changes before={clean(base)} after={wording} />}
        <p className="correction-hint">{isChanged ? texts.previewHint : texts.unchanged}</p>
      </section>

      {problem && <p role="alert">{problem}</p>}
      {question ? (
        <Ask
          question={question === 'discard' ? texts.discardQuestion : texts.restoreQuestion}
          yes={question === 'discard' ? texts.discard : texts.restoreConfirm}
          no={question === 'discard' ? texts.keepWriting : texts.cancel}
          isBusy={isBusy}
          onYes={() => (question === 'discard' ? discard() : void run(onRestore, texts.notChanged))}
          onNo={() => {
            setQuestion(null);
            box.current?.focus();
          }}
        />
      ) : (
        <div className="correction-buttons">
          <ActionButton type="submit" className="primary" disabled={!isChanged || !wording || isBusy}>{isBusy ? texts.saving : texts.save}</ActionButton>
          <button type="button" onClick={cancel}>{texts.cancel}</button>
        </div>
      )}

      {correction && !question && (
        <details className="correction-more">
          <summary>{texts.extracted}</summary>
          <p className="correction-text" dir="auto">{extracted}</p>
          {last && <p className="correction-hint">{texts.undoTo(last.text)}</p>}
          {isChanged && <p className="correction-hint">{texts.finishFirst}</p>}
          <div className="correction-buttons">
            {last && <ActionButton disabled={isChanged || isBusy} onClick={() => void run(onUndo, texts.notChanged)}>{texts.undo}</ActionButton>}
            <ActionButton disabled={isChanged || isBusy} onClick={() => setQuestion('restore')}>{texts.restore}</ActionButton>
          </div>
        </details>
      )}
    </form>
  );
}

function Changes({ before, after }: { before: string; after: string }) {
  return (
    <p className="correction-text" dir="auto">
      {joinChanges(diffWords(before, after), before).map(({ from, to, newFrom, newTo, isSame }) => (isSame
        ? <span key={from}>{before.slice(from, to)}</span>
        : (
          <span key={`${from}-${newFrom}`}>
            {to > from && <del>{before.slice(from, to)}</del>}
            {newTo > newFrom && <ins>{after.slice(newFrom, newTo)}</ins>}
          </span>
        )))}
    </p>
  );
}

function Ask({ question, yes, no, isBusy, onYes, onNo }: {
  question: string; yes: string; no: string; isBusy: boolean; onYes: () => void; onNo: () => void;
}) {
  const refuse = useRef<HTMLButtonElement>(null);
  useEffect(() => { refuse.current?.focus(); }, []);
  return (
    <div role="group" aria-label={question}>
      <p>{question}</p>
      <div className="correction-buttons">
        <ActionButton className="danger" disabled={isBusy} onClick={onYes}>{yes}</ActionButton>
        <button ref={refuse} type="button" onClick={onNo}>{no}</button>
      </div>
    </div>
  );
}
