import { useState } from 'react';
import { Choice } from './choice';
import { passage, texts } from './texts';

const words = texts.views;

export function ViewsDemo() {
  const [view, setView] = useState<'book' | 'original'>('original');
  const [size, setSize] = useState(18);
  return (
    <>
      <Choice label={words.view} value={view} onChange={setView} options={[{ value: 'original', label: words.original }, { value: 'book', label: words.book }]} />
      <div className="tour-screen tour-views">
        {view === 'original'
          ? <div className="tour-original"><h3>14</h3><p>{passage.join(' ')} {passage.join(' ')} {passage.join(' ')}</p></div>
          : <div className="tour-paper" style={{ fontSize: size }}>{passage.map((sentence) => <p key={sentence}>{sentence}</p>)}</div>}
      </div>
      <label className="tour-range">{words.size}
        <input type="range" min={14} max={30} step={2} value={size} onChange={(event) => { setSize(event.currentTarget.valueAsNumber); setView('book'); }} />
      </label>
    </>
  );
}
