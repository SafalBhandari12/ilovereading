import { useState, useSyncExternalStore } from 'react';
import { ActionButton } from '../action-button';
import { formatBytes } from '../storage/format';
import type { LookupResult } from './lookup';
import { allowOnlineLookup } from './online-lookup';
import { canSavePacks } from './pack-cache';
import { getPackStates, packOf, saveDictionary, stopSaving, subscribePacks } from './packs';
import { texts } from './texts';

const { bytes } = packOf('dictionary-en');
const size = formatBytes(bytes);

type NeedsPermission = Extract<LookupResult, { status: 'pack-missing' }>;

/** The word can only be looked up after the reader has decided. */
export const needsPermission = (result: LookupResult): result is NeedsPermission => (
  result.status === 'pack-missing' && (result.reason === 'not-saved' || result.reason === 'damaged-copy')
);

/** Shown instead of a result as long as a lookup would tell the server something about the word. */
export function AskFirst({ isDamaged, onReady }: {
  /** The dictionary is saved, and the file with this word is damaged. */
  isDamaged: boolean;
  /** The word can be looked up now. */
  onReady: () => void;
}) {
  const state = useSyncExternalStore(subscribePacks, getPackStates)['dictionary-en'];
  const [isBusy, setIsBusy] = useState(false);
  const isSaving = state.state === 'saving';
  const canSave = canSavePacks();

  async function save() {
    if (await saveDictionary({ isFresh: isDamaged })) onReady();
  }

  async function lookUpOnline() {
    setIsBusy(true);
    // Not being able to keep the answer only means that the app asks again next time.
    await allowOnlineLookup(true).catch(() => undefined);
    setIsBusy(false);
    onReady();
  }

  return (
    <div className="dictionary-ask">
      <h3>{isDamaged ? texts.damaged : texts.notHere}</h3>
      <p>{isDamaged ? texts.saveAgainHint(size) : canSave ? texts.askHint(size) : texts.cannotSave}</p>
      <p>{isDamaged ? texts.saveAgainPrivacy : texts.askPrivacy}</p>
      {state.state === 'failed' && <p role="alert">{texts.notSaved(state.reason)}</p>}
      {isSaving && (
        <div className="dictionary-progress">
          <progress aria-label={texts.savingShort} max={bytes} value={state.doneBytes} />
          <span>{texts.saving(state.doneBytes, bytes)}</span>
        </div>
      )}
      <div className="dictionary-ask-actions">
        {canSave && (isSaving
          ? <button type="button" onClick={stopSaving}>{texts.stop}</button>
          : <button type="button" className="primary" onClick={() => void save()}>{isDamaged ? texts.saveAgain(size) : texts.save(size)}</button>)}
        {!isSaving && <ActionButton disabled={isBusy} onClick={() => void lookUpOnline()}>{texts.lookUpOnline}</ActionButton>}
      </div>
      {!isSaving && <p className="dictionary-small">{texts.onlineHint}</p>}
    </div>
  );
}
