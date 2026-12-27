import type { SceneFileStore } from './file-store';
import { FileProblem } from './file-kinds';
import { preparePicture } from './own-picture';
import { prepareSound } from './own-sound';
import { addFile, changeMix, forgetFile, maxFilesPerKind, ownChoice } from './settings';
import type { OwnFile, SceneState } from './settings';

/**
 * Whoever keeps the state for more than one tab returns what is stored after the change, or null when it could
 * not be stored. The change can run more than once, on different states.
 */
export type ChangeState = (change: (state: SceneState) => SceneState) => void | Promise<SceneState | null>;

export const canAdd = ({ files }: SceneState, kind: OwnFile['kind']) => files.filter((file) => file.kind === kind).length < maxFilesPerKind;

/** Checks and stores a file, then selects it. Rejects with a FileProblem whose message is for the user. */
export async function addOwnFile(file: File, kind: OwnFile['kind'], store: SceneFileStore, change: ChangeState): Promise<OwnFile> {
  const id = crypto.randomUUID();
  const { details, blob } = kind === 'picture' ? await preparePicture(file, id) : await prepareSound(file, id);
  try {
    await store.put(id, blob);
  } catch (cause) {
    throw new FileProblem(cause instanceof DOMException && cause.name === 'QuotaExceededError'
      ? 'There is not enough free space on this device for this file.'
      : 'This file could not be saved on this device.');
  }
  const stored = await change((state) => changeMix(addFile(state, details), kind === 'picture' ? { picture: ownChoice(id) } : { sound: ownChoice(id) }));
  // Without a stored name the file would be cleared away later, while this tab still shows it.
  if (stored !== undefined && !stored?.files.some((file) => file.id === id)) {
    void change((state) => forgetFile(state, id));
    await store.remove(id).catch(() => undefined);
    throw new FileProblem(stored ? `There are already ${maxFilesPerKind} files here. Remove one to add another.` : 'This file could not be saved on this device.');
  }
  return details;
}

/** Settings let go of the file first and in all tabs, so nothing points to a file that is already deleted. */
export async function removeOwnFile(id: string, store: SceneFileStore, change: ChangeState) {
  try {
    if (await change((state) => forgetFile(state, id)) === null) throw new Error('Settings still name the file.');
    await store.remove(id);
  } catch {
    throw new FileProblem('The file is no longer used, but it could not be deleted from this device.');
  }
}
