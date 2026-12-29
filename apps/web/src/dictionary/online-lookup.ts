import { changePreference, onPreferenceChange, readPreference } from '../storage/preferences';

const preferenceId = 'dictionary';

/** What the settings show. */
let isAllowed = false;
/** A choice that is not stored, or not yet. It holds for this visit. */
let unsaved: boolean | null = null;
const listeners = new Set<() => void>();
let isWatching = false;

/** A choice in another tab is newer than one that could not be stored here. */
function watch() {
  if (isWatching) return;
  isWatching = true;
  onPreferenceChange(preferenceId, () => {
    unsaved = null;
    void mayLookUpOnline();
  });
}

function show(isYes: boolean) {
  if (isYes === isAllowed) return;
  isAllowed = isYes;
  for (const listener of listeners) listener();
}

/**
 * Whether a lookup may ask the server for the small part of the dictionary around a word. False
 * until the reader has said yes, because the request hints at the word. Looked up each time, because
 * a yes can have been taken back in another tab.
 */
export async function mayLookUpOnline(): Promise<boolean> {
  watch();
  const saved = await readPreference(preferenceId).catch(() => undefined);
  const isYes = unsaved ?? (typeof saved === 'object' && saved !== null && 'online' in saved && saved.online === true);
  show(isYes);
  return isYes;
}

/** Holds for this visit even when it could not be saved, which then rejects. */
export async function allowOnlineLookup(isYes: boolean) {
  watch();
  unsaved = isYes;
  show(isYes);
  await changePreference(preferenceId, () => ({ online: isYes }));
  if (unsaved === isYes) unsaved = null;
}

export const getOnlineLookup = () => isAllowed;

export function subscribeOnlineLookup(listener: () => void) {
  listeners.add(listener);
  void mayLookUpOnline();
  return () => { listeners.delete(listener); };
}
