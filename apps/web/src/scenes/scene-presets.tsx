import { useLayoutEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { ChangeState } from './own-files';
import { cleanName, deletePreset, maxNameLength, maxPresets, renamePreset, sameLook, savePreset } from './settings';
import type { ScenePreset, SceneState } from './settings';

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Saved combinations of picture, light, sound and volume. */
export function ScenePresets({ state, onChange }: { state: SceneState; onChange: ChangeState }) {
  const [name, setName] = useState('');
  const [renaming, setRenaming] = useState<{ id: string; name: string } | null>(null);
  const [message, setMessage] = useState('');
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  /** The preset whose Rename button gets the focus back. */
  const returnTo = useRef<string | null>(null);

  useLayoutEffect(() => {
    if (renaming || !returnTo.current) return;
    list.current?.querySelector<HTMLElement>(`[data-rename="${returnTo.current}"]`)?.focus();
    returnTo.current = null;
  }, [renaming]);

  function save(event: FormEvent) {
    event.preventDefault();
    const label = cleanName(name);
    const isKnown = state.presets.some((preset) => sameName(preset.name, label));
    if (!label) { setMessage('Give the preset a name first.'); field.current?.focus(); return; }
    if (!isKnown && state.presets.length >= maxPresets) { setMessage(`You have ${maxPresets} presets, which is the limit. Delete one first.`); return; }
    const id = crypto.randomUUID();
    onChange((old) => savePreset(old, label, id));
    setMessage(isKnown ? `“${label}” was updated.` : `“${label}” was saved.`);
    setName('');
  }

  function rename(event: FormEvent) {
    event.preventDefault();
    if (!renaming) return;
    const label = cleanName(renaming.name);
    if (!label) { setMessage('A preset needs a name.'); return; }
    if (state.presets.some((preset) => preset.id !== renaming.id && sameName(preset.name, label))) {
      setMessage(`Another preset is already called “${label}”.`);
      return;
    }
    onChange((old) => renamePreset(old, renaming.id, label));
    setMessage(`Renamed to “${label}”.`);
    returnTo.current = renaming.id;
    setRenaming(null);
  }

  function remove(preset: ScenePreset) {
    field.current?.focus();
    onChange((old) => deletePreset(old, preset.id));
    setMessage(`“${preset.name}” was deleted.`);
  }

  return (
    <div className="scene-presets">
      <form data-unsaved={name.trim() !== ''} onSubmit={save}>
        <label>
          Name for the current mix
          <input ref={field} type="text" value={name} maxLength={maxNameLength} autoComplete="off" onChange={(event) => setName(event.currentTarget.value)} />
        </label>
        <button type="submit">Save</button>
      </form>
      <p role="status" className="scene-message">{message}</p>
      <ul ref={list}>
        {state.presets.map((preset) => (
          <li key={preset.id}>
            {renaming?.id === preset.id ? (
              <form
                data-unsaved={renaming.name !== preset.name} onSubmit={rename}
                onKeyDown={(event) => {
                  if (event.key !== 'Escape') return;
                  // Escape leaves the field and not the whole panel.
                  event.preventDefault();
                  event.stopPropagation();
                  returnTo.current = preset.id;
                  setRenaming(null);
                }}
              >
                <input
                  type="text" autoFocus value={renaming.name} maxLength={maxNameLength} autoComplete="off" aria-label={`New name for ${preset.name}`}
                  onChange={(event) => setRenaming({ id: preset.id, name: event.currentTarget.value })}
                />
                <button type="submit">Save name</button>
              </form>
            ) : (
              <>
                <button
                  type="button" className="scene-apply"
                  aria-pressed={sameLook(state.mix, preset.mix) && state.mix.volume === preset.mix.volume}
                  onClick={() => onChange((old) => ({ ...old, mix: preset.mix }))}
                >
                  {preset.name}
                </button>
                <button
                  type="button" data-rename={preset.id} aria-label={`Rename ${preset.name}`}
                  onClick={() => { setMessage(''); setRenaming({ id: preset.id, name: preset.name }); }}
                >
                  Rename
                </button>
                <button type="button" aria-label={`Delete ${preset.name}`} onClick={() => remove(preset)}>Delete</button>
              </>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
