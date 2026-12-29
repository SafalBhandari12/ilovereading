import forestSmall from './art/forest-small.webp';
import forestTall from './art/forest-tall.webp';
import forestWide from './art/forest-wide.webp';
import librarySmall from './art/library-small.webp';
import libraryTall from './art/library-tall.webp';
import libraryWide from './art/library-wide.webp';
import midnightSmall from './art/midnight-small.webp';
import midnightTall from './art/midnight-tall.webp';
import midnightWide from './art/midnight-wide.webp';
import rainSmall from './art/rain-small.webp';
import rainTall from './art/rain-tall.webp';
import rainWide from './art/rain-wide.webp';
import type { SceneId, TintId } from './settings';

export type Scene = {
  id: SceneId;
  name: string;
  soundName: string;
  /** Landscape, portrait and preview. The size of the reading area decides which one is loaded. */
  wide: string;
  tall: string;
  small: string;
  /** Shown until the picture is there, and instead of it when it is missing. */
  fallback: string;
  /** How much darker the picture becomes behind dark paper, from 0 to 1. */
  dim: number;
};

export const scenes: Record<SceneId, Scene> = {
  rain: {
    id: 'rain', name: 'Rainy evening', soundName: 'Rain on the window', wide: rainWide, tall: rainTall, small: rainSmall,
    fallback: 'linear-gradient(#27334d, #4c566d 55%, #57525f 82%, #3a2721)', dim: 0.25,
  },
  library: {
    id: 'library', name: 'Traditional library', soundName: 'Quiet room with a fire', wide: libraryWide, tall: libraryTall, small: librarySmall,
    fallback: 'linear-gradient(#5b3a1f, #6a4425 45%, #4a2512 78%, #3a1b0d)', dim: 0.3,
  },
  forest: {
    id: 'forest', name: 'Forest retreat', soundName: 'Birds and leaves', wide: forestWide, tall: forestTall, small: forestSmall,
    fallback: 'linear-gradient(#8fa368, #b9c795 45%, #5f7f3d 74%, #1f3614)', dim: 0.5,
  },
  midnight: {
    id: 'midnight', name: 'Midnight focus', soundName: 'Crickets at night', wide: midnightWide, tall: midnightTall, small: midnightSmall,
    fallback: 'linear-gradient(#080e1f, #1a2b4b 60%, #14243f 68%, #0a1428)', dim: 0,
  },
};

export const tints: Record<TintId, { name: string; color: string }> = {
  none: { name: 'None', color: 'transparent' },
  candle: { name: 'Candle', color: '#e8a35a' },
  rose: { name: 'Sunset', color: '#d98299' },
  moon: { name: 'Moon', color: '#7096dc' },
  dusk: { name: 'Dim', color: '#05070c' },
};
