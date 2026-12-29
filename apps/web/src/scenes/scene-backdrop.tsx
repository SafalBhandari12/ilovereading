import { useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import { scenes, tints } from './catalogue';
import type { SceneFileStore } from './file-store';
import { SceneMotion } from './scene-motion';
import { ownIdOf, sceneOf } from './settings';
import type { SceneState } from './settings';
import { useOwnPicture } from './use-own-picture';
import './scenes.css';

export type SceneBackdropProps = {
  state: SceneState;
  store: SceneFileStore;
  /** Leave out moving parts. Combine the user's choice with `useStillness`. */
  still: boolean;
  /** The page is dark, so the picture behind it becomes darker too. */
  dark?: boolean;
};

/**
 * The picture behind the book. It fills its parent, which needs the class `scene-host`.
 * Shows nothing when no picture is chosen, so the desk colour of the reader stays.
 */
export function SceneBackdrop({ state: { mix, files }, store, still, dark = false }: SceneBackdropProps) {
  const root = useRef<HTMLDivElement>(null);
  const [shape, setShape] = useState<'wide' | 'tall'>();
  const [loaded, setLoaded] = useState<string>();
  const ownId = ownIdOf(mix.picture);
  const own = useOwnPicture(ownId, store);
  const sceneId = sceneOf(mix.picture);
  const isShown = mix.picture !== 'none';

  useLayoutEffect(() => {
    const element = root.current;
    if (!element) return;
    // Half way between the shapes of the two pictures.
    const measure = () => setShape(element.clientWidth / Math.max(1, element.clientHeight) < 0.94 ? 'tall' : 'wide');
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [isShown]);

  if (!isShown) return null;
  const scene = sceneId && scenes[sceneId];
  const ownFile = files.find((file) => file.id === ownId);
  const source = scene ? shape && scene[shape] : own.url;
  const style = {
    '--scene-fallback': scene?.fallback ?? (ownFile?.kind === 'picture' ? ownFile.color : 'transparent'),
    '--scene-tint': tints[mix.tint].color,
    '--scene-strength': mix.strength / 100,
    '--scene-dim': dark ? scene?.dim ?? 0.45 : 0,
  } as CSSProperties;

  return (
    <div ref={root} className="scene-backdrop" aria-hidden="true" data-scene={sceneId ?? 'own'} style={style}>
      <div className="scene-frame" data-shape={scene ? shape : 'own'}>
        {source && (
          <img
            // A new picture gets a new element, so a failed one never leaves its broken mark behind.
            key={source} src={source} alt="" decoding="async" draggable={false} data-loaded={loaded === source || undefined}
            onLoad={() => setLoaded(source)}
          />
        )}
        <span className="scene-tint" data-tint={mix.tint} />
        {sceneId && shape && !still && loaded === source && <SceneMotion scene={sceneId} />}
      </div>
      <span className="scene-dim" />
    </div>
  );
}
