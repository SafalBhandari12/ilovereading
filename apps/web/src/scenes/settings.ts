export const sceneIds = ['rain', 'library', 'forest', 'midnight'] as const;
export type SceneId = (typeof sceneIds)[number];
export const tintIds = ['none', 'candle', 'rose', 'moon', 'dusk'] as const;
export type TintId = (typeof tintIds)[number];

/** A built-in scene, nothing, or a file of the user by its id. */
export type Choice = SceneId | 'none' | `own:${string}`;

/** Everything a preset holds. Each part is independent of the others. */
export type SceneMix = {
  picture: Choice;
  tint: TintId;
  /** Strength of the tint and volume, both whole numbers from 0 to 100. */
  strength: number;
  sound: Choice;
  volume: number;
};

export type ScenePreset = { id: string; name: string; mix: SceneMix };

/** What is known about a file of the user. The file itself is in the scene file store under the same id. */
export type OwnPicture = { id: string; kind: 'picture'; name: string; width: number; height: number; color: string };
export type OwnSound = { id: string; kind: 'sound'; name: string; seconds: number };
export type OwnFile = OwnPicture | OwnSound;

export type SceneState = {
  version: 1;
  mix: SceneMix;
  muted: boolean;
  /** The user prefers a picture that does not move. */
  still: boolean;
  /** Sound goes on while the tab is in the background. */
  playsHidden: boolean;
  presets: ScenePreset[];
  files: OwnFile[];
};

export const maxPresets = 24;
export const maxFilesPerKind = 8;
export const maxNameLength = 40;

/** No scene and no sound until the reader chooses one. */
export const defaultMix: SceneMix = { picture: 'none', tint: 'none', strength: 40, sound: 'none', volume: 60 };

export const defaultState: SceneState = {
  version: 1, mix: defaultMix, muted: false, still: false, playsHidden: false, presets: [], files: [],
};

/** The four ready-made environments. They leave the volume alone, so a scene never becomes louder than the last one. */
export const builtInMixes: Record<SceneId, Omit<SceneMix, 'volume'>> = {
  rain: { picture: 'rain', tint: 'none', strength: 40, sound: 'rain' },
  library: { picture: 'library', tint: 'none', strength: 40, sound: 'library' },
  forest: { picture: 'forest', tint: 'none', strength: 40, sound: 'forest' },
  midnight: { picture: 'midnight', tint: 'none', strength: 40, sound: 'midnight' },
};

export const ownChoice = (id: string): Choice => `own:${id}`;
export const ownIdOf = (choice: Choice) => choice.startsWith('own:') ? choice.slice(4) : null;
export const sceneOf = (choice: Choice): SceneId | null => sceneIds.find((id) => id === choice) ?? null;

export function sameLook(a: Omit<SceneMix, 'volume'>, b: Omit<SceneMix, 'volume'>) {
  return a.picture === b.picture && a.sound === b.sound && a.tint === b.tint && (a.tint === 'none' || a.strength === b.strength);
}

export function cleanName(name: string, fallback = '') {
  // Control characters and text direction marks would let a name disturb the panel around it.
  // eslint-disable-next-line no-control-regex
  const text = name.replace(/[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim();
  return [...text].slice(0, maxNameLength).join('').trim() || fallback;
}

// Reading stored settings. Every field is checked alone, so one bad value costs only itself.

type Fields = Record<string, unknown>;
const fieldsOf = (value: unknown): Fields => typeof value === 'object' && value !== null ? value as Fields : {};
const isId = (value: unknown): value is string => typeof value === 'string' && /^[\w-]{1,64}$/.test(value);
const listOf = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
const flag = (value: unknown, fallback: boolean) => typeof value === 'boolean' ? value : fallback;
const oneOf = <Value extends string>(values: readonly Value[], value: unknown) => values.find((known) => known === value);

function percent(value: unknown, fallback: number) {
  return typeof value === 'number' && Number.isFinite(value) ? Math.round(Math.min(100, Math.max(0, value))) : fallback;
}

function positive(value: unknown) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

function repairFile(value: unknown): OwnFile | null {
  const { id, kind, name, width, height, color, seconds } = fieldsOf(value);
  if (!isId(id)) return null;
  const label = typeof name === 'string' ? cleanName(name) : '';
  if (kind === 'picture') {
    return {
      id, kind, name: label || 'My picture', width: positive(width) ?? 1, height: positive(height) ?? 1,
      color: typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color) ? color : '#3a3a3a',
    };
  }
  return kind === 'sound' ? { id, kind, name: label || 'My sound', seconds: positive(seconds) ?? 0 } : null;
}

function repairMix(value: unknown, files: readonly OwnFile[]): SceneMix {
  const { picture, tint, strength, sound, volume } = fieldsOf(value);
  const choice = (chosen: unknown, kind: OwnFile['kind'], fallback: Choice): Choice => {
    const own = files.find((file) => file.kind === kind && chosen === ownChoice(file.id));
    return own ? ownChoice(own.id) : oneOf([...sceneIds, 'none'] as const, chosen) ?? fallback;
  };
  return {
    picture: choice(picture, 'picture', defaultMix.picture),
    tint: oneOf(tintIds, tint) ?? defaultMix.tint,
    strength: percent(strength, defaultMix.strength),
    sound: choice(sound, 'sound', defaultMix.sound),
    volume: percent(volume, defaultMix.volume),
  };
}

const byId = <Item extends { id: string }>(items: readonly (Item | null)[]) => {
  const seen = new Set<string>();
  return items.filter((item): item is Item => item !== null && !seen.has(item.id) && Boolean(seen.add(item.id)));
};

/** Turns anything that was stored into usable settings. Unknown values become defaults. */
export function repairState(value: unknown): SceneState {
  const stored = fieldsOf(value);
  const all = byId(listOf(stored.files).map(repairFile));
  const files = (['picture', 'sound'] as const).flatMap((kind) => all.filter((file) => file.kind === kind).slice(0, maxFilesPerKind));
  const presets = byId(listOf(stored.presets).map((entry): ScenePreset | null => {
    const { id, name, mix } = fieldsOf(entry);
    return isId(id) ? { id, name: typeof name === 'string' ? cleanName(name, 'Preset') : 'Preset', mix: repairMix(mix, files) } : null;
  })).slice(0, maxPresets);
  return {
    version: 1,
    mix: repairMix(stored.mix, files),
    muted: flag(stored.muted, defaultState.muted),
    still: flag(stored.still, defaultState.still),
    playsHidden: flag(stored.playsHidden, defaultState.playsHidden),
    presets, files,
  };
}

// Changes. Each one returns a new state.

export function changeMix(state: SceneState, change: Partial<SceneMix>): SceneState {
  return { ...state, mix: { ...state.mix, ...change } };
}

/** Saves the current combination. A name that is already used replaces that preset. */
export function savePreset(state: SceneState, name: string, id: string): SceneState {
  const label = cleanName(name);
  if (!label) return state;
  const same = state.presets.find((preset) => preset.name.toLowerCase() === label.toLowerCase());
  if (same) return { ...state, presets: state.presets.map((preset) => preset === same ? { ...preset, mix: state.mix } : preset) };
  if (state.presets.length >= maxPresets) return state;
  return { ...state, presets: [...state.presets, { id, name: label, mix: state.mix }] };
}

/** Another preset may already have the name. Then nothing changes. */
export function renamePreset(state: SceneState, id: string, name: string): SceneState {
  const label = cleanName(name);
  const isTaken = state.presets.some((preset) => preset.id !== id && preset.name.toLowerCase() === label.toLowerCase());
  if (!label || isTaken) return state;
  return { ...state, presets: state.presets.map((preset) => preset.id === id ? { ...preset, name: label } : preset) };
}

export function deletePreset(state: SceneState, id: string): SceneState {
  return { ...state, presets: state.presets.filter((preset) => preset.id !== id) };
}

/** Back to the defaults. Presets and files of the user stay. */
export function resetScene(state: SceneState): SceneState {
  return { ...defaultState, presets: state.presets, files: state.files };
}

export function addFile(state: SceneState, file: OwnFile): SceneState {
  return { ...state, files: [...state.files, file] };
}

export function presetsUsing(state: SceneState, id: string) {
  return state.presets.filter(({ mix }) => mix.picture === ownChoice(id) || mix.sound === ownChoice(id));
}

/** Forgets a file. Whatever used it goes on without a picture or sound. */
export function forgetFile(state: SceneState, id: string): SceneState {
  return repairState({ ...state, files: state.files.filter((file) => file.id !== id) });
}
