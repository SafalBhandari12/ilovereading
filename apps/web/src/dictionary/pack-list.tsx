import { useEffect, useState, useSyncExternalStore } from 'react';
import { allowOnlineLookup, getOnlineLookup, subscribeOnlineLookup } from './online-lookup';
import { getPackStates, packs, refreshPacks, removeDictionary, saveDictionary, stopSaving, subscribePacks } from './packs';
import type { Pack, PackState } from './packs';
import { texts } from './texts';
import './dictionary.css';

/** The language packs of the app, for the settings. */
export default function PackList() {
  const states = useSyncExternalStore(subscribePacks, getPackStates);
  const [note, setNote] = useState('');
  // The files can have been saved or removed elsewhere since the last look.
  useEffect(() => { void refreshPacks(); }, []);
  return (
    <div className="packs">
      <ul>
        {packs.map((pack) => <PackItem key={pack.id} pack={pack} state={states[pack.id]} onNote={setNote} />)}
      </ul>
      <p role="status">{note}</p>
      <p className="dictionary-small">{texts.packs.onlyEnglish}</p>
    </div>
  );
}

function PackItem({ pack, state, onNote }: { pack: Pack; state: PackState; onNote: (note: string) => void }) {
  const { kind, licence, savedWith, bytes } = pack;
  const isOwn = savedWith === 'pack';
  const isSaving = state.state === 'saving';
  const isInOffline = state.state === 'saved' && state.by === 'offline-files';

  async function save() {
    onNote('');
    const isCheck = state.state === 'saved';
    if (!await saveDictionary()) return;
    const after = getPackStates()[pack.id];
    if (isCheck && after.state === 'saved') onNote(texts.packs.checked(after.replaced ?? 0));
  }

  async function remove() {
    await removeDictionary();
    onNote(texts.packs.removed);
  }

  return (
    <li>
      <div className="packs-head">
        <h3>{texts.packs.kind[kind]}</h3>
        <span className="packs-state" data-state={state.state}>{texts.packs.status(state)}</span>
      </div>
      <p>{texts.packs.purpose[kind]}</p>
      <p className="dictionary-small">{texts.packs.facts(pack)} · <a href={licence.url}>{texts.packs.licence}<span className="visually-hidden">: {licence.name}</span></a></p>
      {(isInOffline || !isOwn) && state.state !== 'checking' && <p className="dictionary-small">{isInOffline ? texts.packs.inOffline : texts.packs.withOffline}</p>}
      {state.state === 'failed' && <p role="alert">{texts.notSaved(state.reason)}</p>}
      {isSaving && (
        <div className="dictionary-progress">
          <progress aria-label={texts.packs.kind[kind]} max={bytes} value={state.doneBytes} />
          <span>{state.isCheck ? texts.packs.checking : texts.saving(state.doneBytes, bytes)}</span>
        </div>
      )}
      {isOwn && !isInOffline && state.state !== 'checking' && state.state !== 'unsupported' && (
        <div className="controls">
          {isSaving && <button type="button" onClick={stopSaving}>{texts.stop}</button>}
          {!isSaving && (
            <button type="button" className={state.state === 'saved' ? undefined : 'primary'} onClick={() => void save()}>
              {state.state === 'saved' ? texts.packs.check : state.state === 'partly' ? texts.packs.goOn : texts.packs.save}
            </button>
          )}
          {(state.state === 'saved' || state.state === 'partly') && <button type="button" onClick={() => void remove()}>{texts.packs.remove}</button>}
        </div>
      )}
    </li>
  );
}

/** Whether words may be looked up before the dictionary is saved. */
export function OnlineLookupSetting() {
  const isOn = useSyncExternalStore(subscribeOnlineLookup, getOnlineLookup);
  const [hasFailed, setHasFailed] = useState(false);
  return (
    <div className="packs-setting">
      <label>
        <input
          type="checkbox" checked={isOn} aria-describedby="online-lookup-hint"
          onChange={(event) => {
            setHasFailed(false);
            allowOnlineLookup(event.currentTarget.checked).catch(() => setHasFailed(true));
          }}
        />
        <span>{texts.online}</span>
      </label>
      <p id="online-lookup-hint" className="dictionary-small">{texts.onlineSettingHint}</p>
      {hasFailed && <p role="alert">{texts.settingNotSaved}</p>}
    </div>
  );
}
