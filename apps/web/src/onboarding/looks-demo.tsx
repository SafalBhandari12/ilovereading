import { useState } from 'react';
import { scenes } from '../scenes/catalogue';
import type { SceneId } from '../scenes/settings';
import { Choice } from './choice';
import { passage, texts } from './texts';

const words = texts.looks;
const papers = ['light', 'sepia', 'dark'] as const;
const sceneChoices: { value: SceneId | 'none'; label: string }[] = [
  { value: 'none', label: words.noScene },
  ...Object.values(scenes).map(({ id, name }) => ({ value: id, label: name })),
];

export function LooksDemo() {
  const [paper, setPaper] = useState<typeof papers[number]>('sepia');
  const [scene, setScene] = useState<SceneId | 'none'>('rain');
  return (
    <>
      <div className="tour-screen tour-scene" style={scene === 'none' ? undefined : { backgroundImage: `url("${scenes[scene].small}"), ${scenes[scene].fallback}` }}>
        <div className="tour-paper" data-paper={paper}><p>{passage[0]} {passage[1]}</p></div>
      </div>
      <Choice label={words.paper} value={paper} onChange={setPaper} options={papers.map((value) => ({ value, label: words.papers[value] }))} />
      <Choice label={words.scene} value={scene} onChange={setScene} options={sceneChoices} />
    </>
  );
}
