import { useCallback, useEffect, useId, useRef } from 'react';
import { Icon } from '../shell/icons';
import { AskFirst, needsPermission } from './ask-first';
import { BaseNote } from './entries';
import type { DictionaryEntry } from './lookup';
import { openInDictionary } from './open-word';
import { Problem } from './problem';
import { announcement, texts } from './texts';
import { useLookup } from './use-lookup';
import './dictionary.css';

/** Enough to understand a sentence. The dictionary itself has the rest. */
const shownEntries = 2;
const shownSenses = 2;
/** Longer selections are sentences, and the longest expression in the dictionary is shorter. */
const maxWords = 6;

export type DefineCardProps = {
  /** The selected text. */
  word: string;
  onClose: () => void;
  /** After the dictionary was opened with this word, for whatever else has to happen then. */
  onOpenDictionary?: (word: string) => void;
};

/**
 * What a selected word means, small enough to stand beside the text. The place around it decides
 * where it is and how high it can be. It takes the focus, and the caller gives it back in `onClose`.
 */
export function DefineCard({ word, onClose, onOpenDictionary }: DefineCardProps) {
  const text = word.trim();
  const isTooLong = text.split(/\s+/).length > maxWords;
  const { looked, find } = useLookup();
  const card = useRef<HTMLElement>(null);
  const titleId = useId();

  const look = useCallback(() => { if (!isTooLong) void find(text); }, [find, isTooLong, text]);
  useEffect(look, [look]);
  useEffect(() => { card.current?.focus({ preventScroll: true }); }, []);

  const result = looked.phase === 'done' ? looked.result : null;
  return (
    <section
      ref={card} className="define" tabIndex={-1} role="dialog" aria-labelledby={titleId}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return;
        event.stopPropagation();
        onClose();
      }}
    >
      <header>
        <h2 id={titleId}><span className="visually-hidden">{texts.define(text)}</span><span aria-hidden="true" dir="auto">{text}</span></h2>
        <button type="button" className="define-close" aria-label={texts.close} title={texts.close} onClick={onClose}><Icon name="close" /></button>
      </header>
      <div className="define-body">
        <p role="status" className="visually-hidden">{result ? announcement(result) : looked.phase === 'looking' && texts.lookingUp}</p>
        {isTooLong && <div className="dictionary-problem"><h3>{texts.tooLong}</h3><p>{texts.tooLongHint}</p></div>}
        {looked.phase === 'looking' && <p aria-hidden="true" className="dictionary-small">{texts.lookingUp}</p>}
        {looked.phase === 'failed' && <p role="alert">{texts.unsupported}</p>}
        {result?.status === 'found' && (
          <>
            {result.functionWord && <p className="dictionary-small">{texts.otherUses}</p>}
            {result.entries.slice(0, shownEntries).map((entry, index) => <ShortEntry key={index} word={result.word} entry={entry} />)}
          </>
        )}
        {result && result.status !== 'found' && (needsPermission(result) ? <AskFirst isDamaged={result.reason === 'damaged-copy'} onReady={look} /> : <Problem result={result} onRetry={look} />)}
      </div>
      {result?.status === 'found' && (
        <footer><button type="button" onClick={() => { openInDictionary(text); onOpenDictionary?.(text); }}>{texts.inDictionary}</button></footer>
      )}
    </section>
  );
}

function ShortEntry({ word, entry }: { word: string; entry: DictionaryEntry }) {
  return (
    <article className="define-entry">
      {(entry.baseOf || entry.headword !== word) && <h3>{entry.headword}</h3>}
      <BaseNote word={word} entry={entry} />
      {entry.groups.map(({ partOfSpeech, senses }) => (
        <div key={partOfSpeech}>
          <h4>{partOfSpeech}</h4>
          <ol>{senses.slice(0, shownSenses).map(({ definition }, index) => <li key={index}>{definition}</li>)}</ol>
        </div>
      ))}
    </article>
  );
}
