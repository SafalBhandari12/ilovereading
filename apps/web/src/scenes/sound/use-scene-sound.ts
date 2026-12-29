import { useCallback, useEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import type { SceneFileStore } from '../file-store';
import { soundLimits } from '../own-sound';
import type { SceneState } from '../settings';
import { createSceneSound } from './controller';
import type { SoundSnapshot, SoundWish } from './controller';

const wishOf = ({ mix, muted, playsHidden }: SceneState): SoundWish => ({ sound: mix.sound, volume: mix.volume, muted, playsHidden });

export type SoundControl = SoundSnapshot & {
  /** Call from a user action only. Pass the state when it was changed in the same action. */
  play: (state?: SceneState) => void;
  stop: () => void;
};

/** Sound for as long as the component is shown. Leaving the reader stops it completely. */
export function useSceneSound(state: SceneState, store: SceneFileStore): SoundControl {
  const files = useRef(state.files);
  useEffect(() => { files.current = state.files; }, [state.files]);
  const sound = useMemo(() => createSceneSound({
    async loadOwn(id) {
      const details = files.current.find((file) => file.id === id);
      const blob = await store.get(id);
      return blob && { blob, seconds: details?.kind === 'sound' ? details.seconds : soundLimits.seconds };
    },
  }), [store]);
  const snapshot = useSyncExternalStore(sound.subscribe, sound.getSnapshot);
  const { mix: { sound: choice, volume }, muted, playsHidden } = state;

  useEffect(() => { void sound.update({ sound: choice, volume, muted, playsHidden }); }, [sound, choice, volume, muted, playsHidden]);
  useEffect(() => () => sound.stop(), [sound]);

  const play = useCallback((next: SceneState = state) => { void sound.start(wishOf(next)); }, [sound, state]);
  const stop = useCallback(() => sound.stop(), [sound]);
  return { ...snapshot, play, stop };
}
