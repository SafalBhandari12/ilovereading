import { useId, useRef, useState } from 'react';
import type { DictionaryEntry } from './lookup';
import { texts } from './texts';

type Group = DictionaryEntry['groups'][number];

const collapsedSenses = 4;

function SenseGroup({ group: { partOfSpeech, senses }, headword }: { group: Group; headword: string }) {
  const [expanded, setExpanded] = useState(false);
  const listId = useId();
  const canExpand = senses.length > collapsedSenses + 1;
  const shown = canExpand && !expanded ? senses.slice(0, collapsedSenses) : senses;

  return (
    <div className="dictionary-group">
      <h4>{partOfSpeech}</h4>
      <div>
        <ol id={listId}>
          {shown.map(({ definition, examples, synonyms }, index) => (
            <li key={index}>
              <p className="dictionary-definition">{definition}</p>
              {examples.map(({ text, source }, exampleIndex) => (
                <p key={exampleIndex} className="dictionary-example">
                  <q>{text}</q>{source && <cite> ({source})</cite>}
                </p>
              ))}
              {synonyms.length > 0 && (
                <p className="dictionary-synonyms"><span>{texts.synonyms}</span> {synonyms.join(', ')}</p>
              )}
            </li>
          ))}
        </ol>
        {canExpand && (
          <button
            type="button" className="dictionary-more" aria-expanded={expanded} aria-controls={listId}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? texts.showFewer : texts.showAll(senses.length)}
            <span className="visually-hidden">{texts.senses(partOfSpeech, headword)}</span>
          </button>
        )}
      </div>
    </div>
  );
}

export function BaseNote({ word, entry: { headword, baseOf } }: { word: string; entry: DictionaryEntry }) {
  if (!baseOf) return null;
  return (
    <p className="dictionary-base">
      {baseOf === 'spelling' ? texts.closestSpelling(word) : texts.baseForm(word)}
      <span className="visually-hidden">: {headword}</span>
    </p>
  );
}

export function Entries({ word, entries }: { word: string; entries: DictionaryEntry[] }) {
  const headings = useRef<(HTMLHeadingElement | null)[]>([]);

  return (
    <>
      {entries.length > 1 && (
        // Buttons, because the router of the app reads the address fragment.
        <nav className="dictionary-jump" aria-label={texts.entriesOnPage}>
          <span>{texts.entries(entries.length)}</span>
          {entries.map(({ headword }, index) => (
            <button key={index} type="button" onClick={() => headings.current[index]?.focus()}>{headword}</button>
          ))}
        </nav>
      )}
      {entries.map((entry, index) => (
        <article key={index} className="dictionary-entry">
          <h3 ref={(heading) => { headings.current[index] = heading; }} tabIndex={-1}>{entry.headword}</h3>
          <BaseNote word={word} entry={entry} />
          {entry.groups.map((group) => (
            <SenseGroup key={group.partOfSpeech} group={group} headword={entry.headword} />
          ))}
        </article>
      ))}
    </>
  );
}
