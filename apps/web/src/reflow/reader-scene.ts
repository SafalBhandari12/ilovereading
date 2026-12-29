import { useCallback, useEffect, useRef, useState } from 'react';
import { defaultState, repairState } from '../scenes';
import type { SceneState } from '../scenes';
import { changePreference, onPreferenceChange, readPreference } from '../storage/preferences';
import { removeUnusedSceneFiles, scenePreference } from '../storage/scene-files';
import { readerTexts as texts } from './reader-texts';

type Change = (scene: SceneState) => SceneState;

const changed = (scene: unknown, changes: readonly Change[]) => changes.reduce((state, change) => repairState(change(state)), repairState(scene));

/** The scene is the same for all books and all tabs. Loaded is false until it is known, so that no book is laid out twice. */
export function useScene() {
  const [scene, setScene] = useState<SceneState>(defaultState);
  const [isLoaded, setIsLoaded] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  /** Changes that are shown and not stored yet. Those that could not be stored are tried again with the next one. */
  const unsaved = useRef<readonly Change[]>([]);
  const saving = useRef<Promise<SceneState | null> | null>(null);

  useEffect(() => {
    let isActive = true;
    const load = () => readPreference(scenePreference).then((stored) => { if (isActive) setScene(changed(stored, unsaved.current)); });
    load().catch(() => undefined).finally(() => { if (isActive) setIsLoaded(true); });
    // Clearing up can fail without harm. It is tried again next time.
    removeUnusedSceneFiles().catch(() => undefined);
    const stop = onPreferenceChange(scenePreference, () => { load().catch(() => undefined); });
    return () => {
      isActive = false;
      stop();
    };
  }, []);

  /**
   * Each change is applied to what is stored, so that two tabs do not undo each other. Returns the state
   * that is stored with it, or null when it could not be stored.
   */
  const change = useCallback((make: Change): Promise<SceneState | null> => {
    unsaved.current = [...unsaved.current, make];
    setScene((shown) => changed(shown, [make]));
    // A slider changes many times a second. All that comes while one state is written goes into the next one.
    const next = (saving.current ?? Promise.resolve(null)).then(async (before) => {
      const changes = unsaved.current;
      if (!changes.includes(make)) return before;
      try {
        const stored = await changePreference(scenePreference, (value) => changed(value, changes));
        unsaved.current = unsaved.current.slice(changes.length);
        setScene(changed(stored, unsaved.current));
        setProblem(null);
        return stored;
      } catch {
        setProblem(texts.sceneNotSaved);
        return null;
      }
    });
    saving.current = next;
    return next;
  }, []);

  return { scene, setScene: change, isLoaded, problem };
}
