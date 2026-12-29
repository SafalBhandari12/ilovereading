import type { CSSProperties } from 'react';
import type { SceneId } from './settings';

/** Fixed pseudo-random numbers, so the picture looks the same on every visit. */
const scatter = (index: number, salt: number) => {
  const value = Math.sin(index * 127.1 + salt * 311.7) * 43758.5453;
  return value - Math.floor(value);
};

/** Small lights spread over an area. One element, moved and faded as a whole by the browser's compositor. */
function Specks({ name, count, salt, size }: { name: string; count: number; salt: number; size: number }) {
  return (
    <svg className={`scene-specks scene-${name}`} viewBox="0 0 160 100" preserveAspectRatio="xMidYMid slice">
      {Array.from({ length: count }, (_, index) => (
        <circle
          key={index} cx={(scatter(index, salt) * 160).toFixed(2)} cy={(scatter(index, salt + 1) * 100).toFixed(2)}
          r={(size * (0.4 + 0.6 * scatter(index, salt + 2))).toFixed(3)} opacity={(0.25 + 0.75 * scatter(index, salt + 3)).toFixed(2)}
        />
      ))}
    </svg>
  );
}

/** Falling rain, drawn twice below itself so that it can move on without an end. */
function Rainfall({ depth, count, length }: { depth: 'far' | 'near'; count: number; length: number }) {
  const lines = Array.from({ length: count }, (_, index) => {
    const x = (scatter(index, length) * 192).toFixed(1);
    const y = scatter(index, length + 1) * 100;
    const long = length * (0.5 + 0.5 * scatter(index, length + 2));
    // A line that crosses the lower edge continues at the upper one.
    return `M${x} ${y.toFixed(1)}v${long.toFixed(1)}M${x} ${(y - 100).toFixed(1)}v${long.toFixed(1)}`;
  }).join('');
  return (
    <span className="scene-rainfall" data-depth={depth}>
      {[0, 1].map((copy) => (
        <svg key={copy} viewBox="0 0 192 100" preserveAspectRatio="none"><path d={lines} strokeWidth={depth === 'near' ? 0.16 : 0.1} /></svg>
      ))}
    </span>
  );
}

/** Drops that run down the glass, each at its own place and time. */
const runningDrops = [[0.045, 0.34, 0], [0.085, 0.04, 9], [0.155, 0.4, 15], [0.262, 0.06, 5], [0.41, 0.36, 12], [0.585, 0.05, 2], [0.74, 0.38, 7], [0.835, 0.06, 13], [0.915, 0.36, 4], [0.962, 0.05, 17]] as const;

/** The moving parts of a scene. They only change position and opacity, which costs no layout and no painting. */
export function SceneMotion({ scene }: { scene: SceneId }) {
  switch (scene) {
    case 'rain':
      return (
        <>
          <span className="scene-panes">
            <Rainfall depth="far" count={90} length={7} />
            <Rainfall depth="near" count={46} length={13} />
          </span>
          {runningDrops.map(([x, y, delay]) => (
            <span key={x} className="scene-drop" style={{ '--x': `${x * 100}%`, '--y': `${y * 100}%`, '--delay': `${-delay}s` } as CSSProperties} />
          ))}
          <span className="scene-steam" /><span className="scene-steam" data-second />
          <span className="scene-glow" data-light="candle" />
        </>
      );
    case 'library':
      return (
        <>
          <span className="scene-glow" data-light="ceiling" />
          <span className="scene-glow" data-light="desk" />
          <Specks name="dust" count={26} salt={3} size={0.2} />
          <Specks name="dust-slow" count={18} salt={8} size={0.3} />
        </>
      );
    case 'forest':
      return (
        <>
          <span className="scene-beam" data-beam="1" /><span className="scene-beam" data-beam="2" /><span className="scene-beam" data-beam="3" />
          <span className="scene-mist" />
          <Specks name="dust" count={22} salt={5} size={0.24} />
        </>
      );
    case 'midnight':
      return (
        <>
          <Specks name="stars" count={34} salt={11} size={0.13} />
          <Specks name="stars-late" count={30} salt={17} size={0.12} />
          <span className="scene-glow" data-light="moon" />
          <span className="scene-glow" data-light="cabin" />
          <span className="scene-mist" />
        </>
      );
  }
}
