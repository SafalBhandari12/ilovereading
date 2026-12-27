import type { SceneFileStore } from '../scenes/file-store';
import { repairState } from '../scenes/settings';
import { deleteAsset, getAsset, putAsset } from './assets';
import { result } from './idb';
import { libraryDatabase, writeLibrary } from './library-db';
import type { Preference, StoredAsset } from './library-records';

export const scenePreference = 'scene';

/** The reader's own pictures and sounds for scenes. */
export const sceneFileStore: SceneFileStore = {
  put: (id, blob) => putAsset({ id, kind: 'scene', blob, createdAt: Date.now() }),
  get: async (id) => (await getAsset(id))?.blob ?? null,
  remove: deleteAsset,
};

/** A file is stored before the settings that name it, perhaps in another tab, so a new one is left alone. */
const settleMs = 60 * 60 * 1000;

/**
 * Deletes scene files that no settings name, for example after the app was closed in the middle of adding one.
 * Looks at the settings in the same transaction, because another tab can have changed them a moment ago.
 */
export async function removeUnusedSceneFiles() {
  const assets = await result<StoredAsset[]>((await libraryDatabase()).transaction('assets').objectStore('assets').getAll());
  const settled = assets.filter(({ kind, createdAt }) => kind === 'scene' && createdAt < Date.now() - settleMs);
  if (settled.length === 0) return;
  await writeLibrary(['assets', 'preferences'], async (transaction) => {
    const scene = await result<Preference | undefined>(transaction.objectStore('preferences').get(scenePreference));
    const { files } = repairState(scene?.value);
    for (const { id } of settled) if (!files.some((file) => file.id === id)) transaction.objectStore('assets').delete(id);
  });
}
