import { useState } from 'react';
import { wordKey } from '../search/words';
import { definitions, passage, texts } from './texts';

const words = texts.search;
const pieces = passage.join(' ').split(/([\p{L}\p{N}]+)/u);

/** The same rule as the real search: a word is found by its first letters, in any case. */
function isMatch(piece: string, query: string) {
  return query !== '' && wordKey(piece).startsWith(query);
}

export function SearchDemo() {
  const [query, setQuery] = useState(words.example);
  const [word, setWord] = useState<keyof typeof definitions>('quay');
  const key = wordKey(query.trim());
  const count = pieces.filter((piece) => isMatch(piece, key)).length;
  const entry = definitions[word]!;
  return (
    <>
      <label className="tour-note">{words.field}
        <input type="search" value={query} maxLength={40} onChange={(event) => setQuery(event.currentTarget.value)} />
        <small role="status">{key !== '' && words.found(count)}</small>
      </label>
      <div className="tour-screen">
        <div className="tour-paper"><p>{pieces.map((piece, index) => (isMatch(piece, key) ? <mark key={index}>{piece}</mark> : piece))}</p></div>
      </div>
      <div className="tour-words-to-look-up">
        <span id="tour-look-up">{words.lookUp}</span>
        <div role="group" aria-labelledby="tour-look-up">
          {Object.keys(definitions).map((each) => <button key={each} type="button" aria-pressed={each === word} onClick={() => setWord(each)}>{each}</button>)}
        </div>
      </div>
      <p className="tour-entry" aria-live="polite"><strong>{word}</strong> <em>{entry.kind}</em> {entry.meaning} <small>{words.source}</small></p>
    </>
  );
}
