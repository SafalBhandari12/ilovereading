import { useEffect, useId, useState } from 'react';
import type { ReactNode } from 'react';
import { scenes, tints } from './catalogue';
import type { SceneFileStore } from './file-store';
import type { ChangeState } from './own-files';
import { OwnFiles } from './scene-files';
import { ScenePresets } from './scene-presets';
import { builtInMixes, changeMix, ownChoice, resetScene, sameLook, sceneIds, tintIds } from './settings';
import type { Choice, OwnPicture, SceneState } from './settings';
import type { SoundControl } from './sound/use-scene-sound';
import type { Stillness } from './use-stillness';
import { useOwnPicture } from './use-own-picture';
import './scene-panel.css';

function Group({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return <section className="scene-group" aria-labelledby={id}><h4 id={id}>{title}</h4>{children}</section>;
}

function Slider({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  const id = useId();
  return (
    <div className="scene-slider">
      <label htmlFor={id}>{label}</label>
      <input
        id={id} type="range" min={0} max={100} step={5} value={value} aria-valuetext={`${value}%`}
        onChange={(event) => onChange(event.currentTarget.valueAsNumber)}
      />
      <output htmlFor={id} aria-hidden="true">{value}%</output>
    </div>
  );
}

/** Preview and name of a picture of the user. Says so when the browser has lost the file. */
function OwnPictureLabel({ file, store }: { file: OwnPicture; store: SceneFileStore }) {
  const { url, isMissing } = useOwnPicture(file.id, store);
  return (
    <>
      <span className="scene-preview" style={{ background: file.color }}>{url && <img src={url} alt="" />}</span>
      <span>{file.name}{isMissing && ' (file not found)'}</span>
    </>
  );
}

function soundText({ status, problem }: SoundControl, { mix, muted }: SceneState) {
  if (problem) return problem;
  if (status === 'starting') return 'Starting…';
  if (status === 'playing') return 'Playing.';
  if (status === 'interrupted') return 'The device stopped the sound. Press Play to go on.';
  if (status === 'silent') return muted ? 'Muted.' : mix.volume === 0 ? 'The volume is 0.' : 'Paused while this tab is hidden.';
  return mix.sound === 'none' ? 'No sound chosen.' : 'Off. It starts only when you press Play.';
}

const stillText = {
  'reduced-motion': 'Your device asks for reduced motion, so the picture stands still.',
  'weak-device': 'This device has little memory or saves data, so the picture stands still.',
  'low-battery': 'The battery is low, so the picture stands still.',
};

export type ScenePanelProps = {
  state: SceneState;
  /** Receives a function from the old state to the new one, like the setter of `useState`. */
  onChange: ChangeState;
  sound: SoundControl;
  store: SceneFileStore;
  /** From `useStillness`. */
  stillness: Stillness;
  /** The original pages are shown, which have no scene behind them. */
  isOriginal?: boolean;
};

/** Everything about the surroundings of the book. Goes inside a panel or bottom sheet that brings its own title. */
export function ScenePanel({ state, onChange, sound, store, stillness, isOriginal = false }: ScenePanelProps) {
  const { mix } = state;
  const name = useId();
  const [hasForcedColors, setHasForcedColors] = useState(() => matchMedia('(forced-colors: active)').matches);
  const [said, setSaid] = useState('');
  const change = (part: Partial<SceneState['mix']>) => onChange((old) => changeMix(old, part));
  const isOn = sound.status !== 'off' && sound.status !== 'failed' && sound.status !== 'interrupted';

  useEffect(() => {
    const query = matchMedia('(forced-colors: active)');
    const update = () => setHasForcedColors(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);

  /** Choosing a sound is a user action, and hearing it is the point of the choice. */
  function chooseSound(choice: Choice) {
    const next = changeMix(state, { sound: choice });
    change({ sound: choice });
    if (choice === 'none') sound.stop(); else sound.play(next);
  }

  function togglePlay() {
    if (isOn && sound.status !== 'silent') { sound.stop(); return; }
    // Play means that something can be heard.
    const next = { ...state, muted: false, mix: { ...mix, volume: mix.volume || 60 } };
    onChange((old) => ({ ...old, muted: false, mix: { ...old.mix, volume: old.mix.volume || 60 } }));
    sound.play(next);
  }

  const pictures = state.files.filter((file) => file.kind === 'picture');
  const sounds = state.files.filter((file) => file.kind === 'sound');

  return (
    <div className="scene-panel">
      {isOriginal && <p className="scene-hint">The original pages are shown without picture and light. Both appear when you read as a book. The sound plays here too.</p>}
      <Group title="Scenes">
        <div className="scene-cards">
          {sceneIds.map((id) => (
            <button
              key={id} type="button" className="scene-card" aria-pressed={sameLook(mix, builtInMixes[id])}
              onClick={() => change(builtInMixes[id])}
            >
              <span className="scene-preview" style={{ background: scenes[id].fallback }}><img src={scenes[id].small} alt="" width={320} height={200} /></span>
              <span>{scenes[id].name}</span>
            </button>
          ))}
        </div>
        <p className="scene-hint">A scene sets picture, light and sound. Below you can mix them.</p>
      </Group>

      <Group title="Picture">
        <fieldset className="scene-pictures">
          <legend className="scene-hidden">Picture</legend>
          <label>
            <input type="radio" name={`${name}-picture`} checked={mix.picture === 'none'} onChange={() => change({ picture: 'none' })} />
            <span className="scene-preview scene-preview-none" />
            <span>None</span>
          </label>
          {sceneIds.map((id) => (
            <label key={id}>
              <input type="radio" name={`${name}-picture`} checked={mix.picture === id} onChange={() => change({ picture: id })} />
              <span className="scene-preview" style={{ background: scenes[id].fallback }}><img src={scenes[id].small} alt="" width={320} height={200} /></span>
              <span>{scenes[id].name}</span>
            </label>
          ))}
          {pictures.map((file) => (
            <label key={file.id}>
              <input
                type="radio" name={`${name}-picture`} checked={mix.picture === ownChoice(file.id)}
                onChange={() => change({ picture: ownChoice(file.id) })}
              />
              <OwnPictureLabel file={file} store={store} />
            </label>
          ))}
        </fieldset>
        {hasForcedColors && <p className="scene-hint">Your device sets its own high-contrast colours, so the picture is not shown.</p>}
        <OwnFiles kind="picture" state={state} store={store} onChange={onChange} />
        <label className="scene-check">
          <input
            type="checkbox" checked={!state.still && !stillness} disabled={stillness !== null}
            onChange={(event) => { const still = !event.currentTarget.checked; onChange((old) => ({ ...old, still })); }}
          />
          <span>Moving picture</span>
        </label>
        {stillness && <p className="scene-hint">{stillText[stillness]}</p>}
      </Group>

      <Group title="Light">
        <fieldset className="scene-lights">
          <legend className="scene-hidden">Colour of the light</legend>
          {tintIds.map((id) => (
            <label key={id}>
              <input type="radio" name={`${name}-tint`} checked={mix.tint === id} onChange={() => change({ tint: id })} />
              <span className="scene-swatch" data-tint={id} style={{ background: tints[id].color }} />
              <span>{tints[id].name}</span>
            </label>
          ))}
        </fieldset>
        {mix.tint !== 'none' && <Slider label="Strength" value={mix.strength} onChange={(strength) => change({ strength })} />}
      </Group>

      <Group title="Sound">
        <fieldset className="scene-sounds">
          <legend className="scene-hidden">Sound</legend>
          <label>
            <input type="radio" name={`${name}-sound`} checked={mix.sound === 'none'} onChange={() => chooseSound('none')} />
            <span>None</span>
          </label>
          {sceneIds.map((id) => (
            <label key={id}>
              <input type="radio" name={`${name}-sound`} checked={mix.sound === id} onChange={() => chooseSound(id)} />
              <span>{scenes[id].soundName}</span>
            </label>
          ))}
          {sounds.map((file) => (
            <label key={file.id}>
              <input
                type="radio" name={`${name}-sound`} checked={mix.sound === ownChoice(file.id)}
                onChange={() => chooseSound(ownChoice(file.id))}
              />
              <span>{file.name}</span>
            </label>
          ))}
        </fieldset>
        <div className="scene-player">
          <button type="button" disabled={mix.sound === 'none'} onClick={togglePlay}>
            {isOn && sound.status !== 'silent' ? 'Stop' : 'Play'}
          </button>
          <button
            type="button" aria-pressed={state.muted} disabled={mix.sound === 'none'}
            onClick={() => onChange((old) => ({ ...old, muted: !old.muted }))}
          >
            Mute
          </button>
          <p role="status" data-problem={sound.status === 'failed' || undefined}>{soundText(sound, state)}</p>
        </div>
        <Slider label="Volume" value={mix.volume} onChange={(volume) => change({ volume })} />
        <OwnFiles kind="sound" state={state} store={store} onChange={onChange} />
        <label className="scene-check">
          <input
            type="checkbox" checked={state.playsHidden}
            onChange={(event) => { const playsHidden = event.currentTarget.checked; onChange((old) => ({ ...old, playsHidden })); }}
          />
          <span>Keep playing while this tab is hidden</span>
        </label>
      </Group>

      <Group title="My presets">
        <ScenePresets state={state} onChange={onChange} />
      </Group>

      <div className="scene-reset">
        <button
          type="button"
          onClick={() => { sound.stop(); onChange(resetScene); setSaid('Everything is back to the start. Your presets and files are still here.'); }}
        >
          Reset scene and sound
        </button>
        <p role="status">{said}</p>
      </div>
    </div>
  );
}
