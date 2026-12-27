import { useCallback, useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { AskFirst, needsPermission } from './ask-first';
import { credits } from './dictionary';
import { Entries } from './entries';
import type { PackCredits } from './lookup';
import { onWordWanted, takeWord } from './open-word';
import { Problem } from './problem';
import { announcement, texts } from './texts';
import { useLookup } from './use-lookup';
import './dictionary.css';

export default function DictionaryPanel() {
  const [text, setText] = useState('');
  const [source, setSource] = useState<PackCredits | null>(null);
  const { looked, find } = useLookup();
  const lastInput = useRef('');
  const input = useRef<HTMLInputElement>(null);
  const isDone = looked.phase === 'done';

  // Asked again after a result, because the files may only be there now.
  useEffect(() => { if (!source) void credits().then(setSource); }, [source, looked]);

  const lookUp = useCallback((word: string) => {
    lastInput.current = word;
    setText(word);
    void find(word);
  }, [find]);

  useEffect(() => {
    const take = () => {
      const word = takeWord();
      if (word) lookUp(word);
    };
    take();
    return onWordWanted(take);
  }, [lookUp]);

  function retry() {
    // The button that had the focus leaves the page with the old result.
    input.current?.focus();
    void find(lastInput.current);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (text.trim()) lookUp(text);
  }

  const result = isDone ? looked.result : null;
  return (
    <section className="dictionary" aria-labelledby="dictionary-title">
      <h2 id="dictionary-title">{texts.title}</h2>
      <form role="search" aria-label={texts.title} onSubmit={submit}>
        <label htmlFor="dictionary-word" className="visually-hidden">{texts.word}</label>
        <div className="dictionary-field">
          {/* Browser spell checkers and autofill can send or store what is typed. */}
          <input
            ref={input} id="dictionary-word" type="text" value={text} placeholder={texts.word} onChange={(event) => setText(event.target.value)}
            autoCapitalize="none" autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="search" maxLength={200} required
          />
          <button type="submit" className="primary">{texts.lookUp}</button>
        </div>
      </form>
      <p role="status" className="visually-hidden">{result ? announcement(result) : looked.phase === 'looking' && texts.lookingUp}</p>
      {looked.phase === 'failed' && <p role="alert">{texts.unsupported}</p>}
      {isDone && result && (
        <div key={looked.id} className="dictionary-result">
          {result.status === 'found' && (
            <>
              {result.functionWord && <p className="dictionary-base">{texts.otherUses}</p>}
              <Entries word={result.word} entries={result.entries} />
            </>
          )}
          {result.status !== 'found' && (needsPermission(result)
            ? <AskFirst isDamaged={result.reason === 'damaged-copy'} onReady={retry} />
            : <Problem result={result} onRetry={retry} />)}
        </div>
      )}
      {looked.phase === 'idle' && (
        <p className="dictionary-hint">
          {texts.hint}{' '}
          {texts.hintWords.map((word) => <button key={word} type="button" onClick={() => lookUp(word)}>{word}</button>)}
        </p>
      )}
      {source && (
        <footer className="dictionary-credits">
          <p>{source.attribution} {source.changes}{' '}<a href={source.licenceUrl}>{texts.licence}</a></p>
        </footer>
      )}
    </section>
  );
}
