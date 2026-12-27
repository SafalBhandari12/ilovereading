import { useCallback, useEffect, useRef, useState } from 'react';
import type { SyntheticEvent } from 'react';
import { collectFacts } from './facts';
import { composeMessage, feedbackKinds, longestPaste } from './message';
import { PassOn } from './pass-on';
import { texts } from './texts';
import { useDraft } from './use-draft';
import type { DraftState } from './use-draft';
import './feedback.css';

const said: Partial<Record<DraftState, string>> = {
  saved: texts.draftSaved, deleted: texts.draftDeleted, followed: texts.draftFollowed, gone: texts.draftGone,
};
const wrong: Partial<Record<DraftState, string>> = {
  unread: texts.draftUnread, failed: texts.draftFailed, 'not-deleted': texts.deleteFailed,
  'changed-elsewhere': texts.changedElsewhere, 'deleted-elsewhere': texts.deletedElsewhere,
};

export default function FeedbackView() {
  const { draft, state, change, remove, keepOwn, takeOther } = useDraft();
  const [isCollecting, setIsCollecting] = useState(false);
  const [isMissing, setIsMissing] = useState(false);
  const [refused, setRefused] = useState<{ field: string; length: number } | null>(null);
  /** Facts are only added by the newest wish for them. */
  const wish = useRef(0);
  const message = useRef<HTMLTextAreaElement>(null);
  const { kind, text, diagnostics } = draft;

  const forgetFacts = useCallback(() => {
    wish.current += 1;
    setIsCollecting(false);
  }, []);
  useEffect(() => forgetFacts, [forgetFacts]);
  // Facts that come after the draft was deleted would begin a new one.
  useEffect(() => { if (state === 'deleted' || state === 'gone') forgetFacts(); }, [state, forgetFacts]);

  async function addFacts(isWanted: boolean) {
    forgetFacts();
    if (!isWanted) return change({ diagnostics: null });
    const own = wish.current;
    setIsCollecting(true);
    const facts = await collectFacts();
    if (own !== wish.current) return;
    setIsCollecting(false);
    change({ diagnostics: facts });
  }

  /** Runs what a button is for that goes away with it. */
  function andGoOn(step: () => Promise<void> | void) {
    void Promise.resolve(step()).then(() => message.current?.focus());
  }

  /** Text that is too long is refused as a whole. A part of it could lack the line that matters. */
  function refuseLong(event: SyntheticEvent<HTMLTextAreaElement>, added: DataTransfer) {
    const { id, value, selectionStart, selectionEnd } = event.currentTarget;
    // A field keeps one character for the end of a line. The clipboard of Windows has two.
    const length = value.length - (selectionEnd - selectionStart) + added.getData('text').replaceAll('\r\n', '\n').length;
    if (length > longestPaste) event.preventDefault();
    setRefused(length > longestPaste ? { field: id, length } : null);
  }
  const refusal = (field: string) => refused?.field === field && <p role="alert">{texts.tooLong(refused.length, longestPaste)}</p>;

  /** Null, with the reason on the page, while there is nothing to pass on. */
  function compose() {
    setIsMissing(!text.trim());
    if (text.trim()) return composeMessage(kind, text, diagnostics);
    message.current?.focus();
    return null;
  }

  if (state === 'loading') return <p role="status">{texts.loading}</p>;
  return (
    <section className="feedback" aria-labelledby="feedback-title">
      <h2 id="feedback-title">{texts.title}</h2>
      <p>{texts.intro}</p>

      <fieldset className="feedback-kinds">
        <legend>{texts.kind}</legend>
        {feedbackKinds.map((value) => (
          <label key={value}>
            <input type="radio" name="feedback-kind" checked={kind === value} onChange={() => change({ kind: value })} />
            {texts.kinds[value]}
          </label>
        ))}
      </fieldset>

      <div className="feedback-field">
        <label htmlFor="feedback-text">{texts.text}</label>
        <p id="feedback-hint" className="feedback-muted">{texts.textHint}</p>
        <textarea
          ref={message} id="feedback-text" rows={8} value={text}
          aria-describedby={isMissing ? 'feedback-missing feedback-hint' : 'feedback-hint'} aria-invalid={isMissing || undefined}
          onPaste={(event) => refuseLong(event, event.clipboardData)} onDrop={(event) => refuseLong(event, event.dataTransfer)}
          onChange={({ target }) => { change({ text: target.value }); setIsMissing(false); setRefused(null); }}
        />
        {refusal('feedback-text')}
        {isMissing && <p id="feedback-missing" role="alert">{texts.empty}</p>}
      </div>

      <label className="feedback-facts">
        <input type="checkbox" checked={isCollecting || diagnostics !== null} onChange={({ target }) => void addFacts(target.checked)} />
        <span>{texts.addFacts}<span className="feedback-muted">{texts.addFactsHint}</span></span>
      </label>
      {diagnostics !== null && (
        <div className="feedback-field">
          <label htmlFor="feedback-diagnostics">{texts.facts}</label>
          <p id="feedback-diagnostics-hint" className="feedback-muted">{texts.factsHint}</p>
          <textarea
            id="feedback-diagnostics" className="feedback-code" rows={12} value={diagnostics} spellCheck={false}
            aria-describedby="feedback-diagnostics-hint"
            onPaste={(event) => refuseLong(event, event.clipboardData)} onDrop={(event) => refuseLong(event, event.dataTransfer)}
            onChange={({ target }) => { change({ diagnostics: target.value }); setRefused(null); }}
          />
          {refusal('feedback-diagnostics')}
        </div>
      )}

      <div className="feedback-draft">
        <p role="status">{isCollecting ? texts.collecting : said[state] ?? ''}</p>
        {(text || diagnostics !== null) && <button type="button" onClick={() => { forgetFacts(); andGoOn(remove); }}>{texts.deleteDraft}</button>}
      </div>
      {wrong[state] && <p role="alert">{wrong[state]}</p>}
      {state === 'changed-elsewhere' && (
        <div className="controls">
          <button type="button" onClick={() => andGoOn(keepOwn)}>{texts.keepOwn}</button>
          <button type="button" onClick={() => andGoOn(takeOther)}>{texts.takeOther}</button>
        </div>
      )}
      {state === 'deleted-elsewhere' && <div className="controls"><button type="button" onClick={() => andGoOn(keepOwn)}>{texts.saveOwn}</button></div>}

      <PassOn kind={kind} message={composeMessage(kind, text, diagnostics)} isReady={Boolean(text.trim())} compose={compose} />
    </section>
  );
}
