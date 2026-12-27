// Test-only page: the scenes with a mock book. See serve.ts, tests/scenes.spec.ts and docs/agents/environments.md.
import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../style.css';
import './harness.css';
import { memoryFileStore, repairState, SceneBackdrop, ScenePanel, useSceneSound, useStillness } from '../index';
import type { SceneState } from '../index';
import { sceneIds } from '../settings';
import { listen, measureScene } from './measure';
import { soundExample } from './sound-example';

const store = memoryFileStore();
const contexts: AudioContext[] = [];
const urls = new Set<string>();

/** Counts audio contexts and object URLs, so tests can see that nothing is left behind. */
if ('AudioContext' in window) {
  const RealContext = window.AudioContext;
  window.AudioContext = class extends RealContext {
    constructor(options?: AudioContextOptions) { super(options); contexts.push(this); }
  };
}
const makeUrl = URL.createObjectURL.bind(URL);
const giveBack = URL.revokeObjectURL.bind(URL);
URL.createObjectURL = (file) => { const url = makeUrl(file); urls.add(url); return url; };
URL.revokeObjectURL = (url) => { urls.delete(url); giveBack(url); };

const query = new URLSearchParams(location.search);
const key = 'scenes-demo';
let show: (change: (state: SceneState) => SceneState) => void = () => undefined;
const api = {
  ids: sceneIds, contexts, urls, store, measure: measureScene, listen, soundExample,
  set: (change: Partial<SceneState>) => show((state) => repairState({ ...state, ...change })),
};
declare global { interface Window { scenesDemo: typeof api } }

const text = 'The rain had been falling since noon, and by evening nobody in the house spoke of it any more. It was simply there, like the clock in the hall. She turned the page and read on, while the lamp drew its small circle on the table and the garden went slowly dark behind the glass. ';

function Reader({ isDark }: { isDark: boolean }) {
  const [state, setState] = useState<SceneState>(() => repairState(JSON.parse(sessionStorage.getItem(key) ?? 'null')));
  const [isOpen, setIsOpen] = useState(query.has('panel'));
  const sound = useSceneSound(state, store);
  const stillness = useStillness();
  useEffect(() => { sessionStorage.setItem(key, JSON.stringify(state)); }, [state]);
  // Tests wait for this, so they never change a state that is not there yet.
  useEffect(() => { show = setState; window.scenesDemo = api; }, []);
  return (
    <>
      <div className="demo-desk scene-host">
        <SceneBackdrop state={state} store={store} still={state.still || stillness !== null} dark={isDark} />
        {query.has('empty') ? <p className="scene-plate">No text was found in this PDF.</p> : (
          <div className="demo-book"><div>{[1, 2, 3, 4].map((part) => <p key={part}>{text}{text}</p>)}</div><div>{[1, 2, 3, 4].map((part) => <p key={part}>{text}{text}</p>)}</div></div>
        )}
      </div>
      {isOpen && (
        <section className="demo-panel" aria-label="Scene and sound">
          <h3>Scene and sound</h3>
          <ScenePanel state={state} onChange={setState} sound={sound} store={store} stillness={stillness} />
        </section>
      )}
      <button type="button" className="demo-open" style={{ position: 'absolute', insetBlockStart: '.4rem', insetInlineEnd: '.75rem' }} aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)}>Scene</button>
    </>
  );
}

function Demo() {
  const [isReading, setIsReading] = useState(true);
  const isDark = query.has('dark');
  return (
    <main className="demo" data-dark={isDark || undefined} style={{ maxInlineSize: 'none', padding: 0, position: 'relative', colorScheme: isDark ? 'dark' : 'light' }}>
      <header className="demo-bar">
        <button type="button" onClick={() => setIsReading(!isReading)}>{isReading ? 'Leave the reader' : 'Open the reader'}</button>
      </header>
      {isReading && <Reader isDark={isDark} />}
    </main>
  );
}

const root = document.getElementById('root');
if (root) createRoot(root).render(<Demo />);
