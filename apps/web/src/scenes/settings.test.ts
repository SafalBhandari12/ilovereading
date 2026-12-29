import { describe, expect, it } from 'vitest';
import {
  addFile, builtInMixes, changeMix, cleanName, defaultState, deletePreset, forgetFile, maxFilesPerKind, maxNameLength, maxPresets,
  ownChoice, renamePreset, repairState, resetScene, sameLook, savePreset,
} from './settings';
import type { OwnPicture, OwnSound, SceneState } from './settings';

const picture: OwnPicture = { id: 'pic-1', kind: 'picture', name: 'Harbour', width: 800, height: 600, color: '#102030' };
const sound: OwnSound = { id: 'snd-1', kind: 'sound', name: 'Stream', seconds: 40 };

describe('stored settings', () => {
  it.each([undefined, null, 7, 'x', [], {}, { mix: 3, presets: 'no', files: {} }])('turns %j into the defaults', (value) => {
    expect(repairState(value)).toEqual(defaultState);
  });

  it('survives being stored as JSON', () => {
    const state = savePreset(changeMix(addFile(addFile(defaultState, picture), sound), {
      picture: ownChoice('pic-1'), sound: ownChoice('snd-1'), tint: 'moon', strength: 70, volume: 25,
    }), 'Evening', 'p1');
    expect(repairState(JSON.parse(JSON.stringify(state)))).toEqual(state);
  });

  it('repairs each bad value alone', () => {
    const state = repairState({
      version: 1, muted: 'yes', still: true, playsHidden: 1,
      mix: { picture: 'volcano', tint: 'candle', strength: 250, sound: 'forest', volume: Number.NaN },
    });
    expect(state.mix).toEqual({ picture: 'none', tint: 'candle', strength: 100, sound: 'forest', volume: 60 });
    expect(state).toMatchObject({ muted: false, still: true, playsHidden: false });
  });

  it('lets go of files that are unknown, of the wrong kind or have an unsafe id', () => {
    const state = repairState({
      files: [picture, { ...sound, id: '../secret' }, { id: 'odd', kind: 'video' }, picture],
      mix: { picture: 'own:gone', sound: 'own:pic-1' },
      presets: [{ id: 'p', name: 'A', mix: { picture: 'own:pic-1' } }, { id: 'p', name: 'Twice' }, { name: 'No id' }],
    });
    expect(state.files).toEqual([picture]);
    expect(state.mix).toMatchObject({ picture: 'none', sound: 'none' });
    expect(state.presets.map(({ name, mix }) => [name, mix.picture])).toEqual([['A', 'own:pic-1']]);
  });

  it('keeps lists bounded and refuses style code as a colour', () => {
    const state = repairState({
      files: Array.from({ length: 30 }, (_, index) => ({ ...picture, id: `f${index}`, color: 'url(https://example.org)' })),
      presets: Array.from({ length: 99 }, (_, index) => ({ id: `p${index}`, name: 'x'.repeat(500) })),
    });
    expect(state.files).toHaveLength(maxFilesPerKind);
    expect(state.files[0]).toMatchObject({ color: '#3a3a3a' });
    expect(state.presets).toHaveLength(maxPresets);
    expect(state.presets[0]?.name).toHaveLength(maxNameLength);
  });

  it('cleans names', () => {
    expect(cleanName('  two\n\twords ')).toBe('two words');
    expect(cleanName('a\u202eb')).toBe('a b');
    expect(cleanName('\u0000', 'Preset')).toBe('Preset');
    expect([...cleanName('🌧'.repeat(60))]).toHaveLength(maxNameLength);
  });
});

describe('changes', () => {
  it('combines the sound of one scene with the picture of another', () => {
    const { mix } = changeMix(changeMix(defaultState, builtInMixes.library), { sound: 'rain' });
    expect(mix).toMatchObject({ picture: 'library', sound: 'rain', volume: defaultState.mix.volume });
    expect(sameLook(mix, builtInMixes.library)).toBe(false);
  });

  it('ignores the strength of a light that is off', () => {
    expect(sameLook({ ...builtInMixes.rain, strength: 90 }, builtInMixes.rain)).toBe(true);
    expect(sameLook({ ...builtInMixes.rain, tint: 'moon', strength: 90 }, { ...builtInMixes.rain, tint: 'moon' })).toBe(false);
  });

  it('saves, updates, renames and deletes presets', () => {
    let state = savePreset(changeMix(defaultState, { volume: 10 }), ' Tea ', 'a');
    state = savePreset(changeMix(state, { volume: 80 }), 'tea', 'b');
    expect(state.presets).toEqual([{ id: 'a', name: 'Tea', mix: { ...defaultState.mix, volume: 80 } }]);
    state = savePreset(state, 'Work', 'c');
    expect(renamePreset(state, 'c', 'TEA')).toBe(state);
    expect(renamePreset(state, 'c', '  ')).toBe(state);
    expect(renamePreset(state, 'c', 'Study').presets[1]?.name).toBe('Study');
    expect(deletePreset(state, 'a').presets.map(({ id }) => id)).toEqual(['c']);
    expect(savePreset(state, ' ', 'd')).toBe(state);
  });

  it('resets the scene but keeps presets and files', () => {
    const state: SceneState = { ...savePreset(addFile(changeMix(defaultState, builtInMixes.rain), picture), 'Mine', 'a'), muted: true, still: true };
    expect(resetScene(state)).toEqual({ ...defaultState, presets: state.presets, files: [picture] });
  });

  it('forgets a file everywhere it is used', () => {
    const own = changeMix(addFile(addFile(defaultState, picture), sound), { picture: ownChoice('pic-1'), sound: ownChoice('snd-1') });
    const state = forgetFile(savePreset(own, 'Mine', 'a'), 'pic-1');
    expect(state.files).toEqual([sound]);
    expect(state.mix).toMatchObject({ picture: 'none', sound: 'own:snd-1' });
    expect(state.presets[0]?.mix).toMatchObject({ picture: 'none', sound: 'own:snd-1' });
  });
});
