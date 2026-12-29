import { useState } from 'react';
import { passage, texts } from './texts';

const words = texts.marks;

export function MarksDemo() {
  const [marked, setMarked] = useState<number | null>(null);
  const [note, setNote] = useState('');
  return (
    <>
      <p className="tour-hint">{words.hint}</p>
      <div className="tour-screen">
        <div className="tour-paper">
          <p>
            {passage.map((sentence, index) => (
              <span key={sentence}>
                <button type="button" className="tour-sentence" aria-pressed={marked === index} onClick={() => setMarked(marked === index ? null : index)}>{sentence}</button>{' '}
              </span>
            ))}
          </p>
        </div>
      </div>
      <label className="tour-note" hidden={marked === null}>{words.note}
        <input type="text" value={note} placeholder={words.notePlaceholder} onChange={(event) => setNote(event.currentTarget.value)} />
        <small>{words.noteHint}</small>
      </label>
    </>
  );
}
