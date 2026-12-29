import scalarCoreUrl from 'tesseract.js-core/tesseract-core-lstm.wasm.js?url&no-inline';
import simdCoreUrl from 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js?url&no-inline';
import modelUrl from '@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz?url&no-inline';
import workerUrl from 'tesseract.js/dist/worker.min.js?url&no-inline';
import { toStorageError } from '../storage/errors';
import type { StorageErrorCode } from '../storage/errors';
import { dictionaryCache, dictionaryReader } from './dictionary';
import { canSavePacks, countSaved, removePack, savePack } from './pack-cache';
import type { SavedFile } from './pack-cache';
import { manifestSha256 } from './pack-pin';
import { PackMissingError } from './pack-reader';

export type PackId = 'dictionary-en' | 'recognition-en';

/** What a pack is, without having to download it. Every language that can be chosen has an entry here, and no other. */
export type Pack = {
  id: PackId;
  kind: 'dictionary' | 'recognition';
  /** BCP 47. */
  language: string;
  title: string;
  version: string;
  bytes: number;
  licence: { name: string; url: string };
  /** `pack`: can be saved and removed alone. `offline-files`: only together with the rest of the app. */
  savedWith: 'pack' | 'offline-files';
};

/** Of the files in dictionary/en, checked by packs.test.ts. */
const dictionaryManifestBytes = 47_836;

export const packs: readonly Pack[] = [
  {
    id: 'dictionary-en', kind: 'dictionary', language: 'en', title: 'Open English WordNet 2026+', version: '2026.1', bytes: 9_355_382,
    licence: { name: 'CC BY 4.0 and WordNet License', url: `${dictionaryReader.baseUrl}LICENSE.txt` }, savedWith: 'pack',
  },
  {
    id: 'recognition-en', kind: 'recognition', language: 'en', title: 'Tesseract', version: '7.0.0, model 4.0.0', bytes: 10_860_136,
    licence: { name: 'Apache 2.0', url: '/licenses/ocr/NOTICE.txt' }, savedWith: 'offline-files',
  },
];

export const packOf = (id: PackId) => packs.find((pack) => pack.id === id)!;

/** All files of the dictionary. Its list is itself checked against the hash in this build. */
async function dictionaryFiles(): Promise<SavedFile[]> {
  const { licence, shards } = await dictionaryReader.readManifest();
  const file = ({ path, bytes, sha256 }: { path: string; bytes: number; sha256: string }) => ({ url: `${dictionaryReader.baseUrl}${path}`, bytes, sha256 });
  return [
    { url: `${dictionaryReader.baseUrl}manifest.json`, bytes: dictionaryManifestBytes, sha256: manifestSha256 },
    file(licence.file), ...shards.map(file),
  ];
}

const recognitionFiles = [scalarCoreUrl, simdCoreUrl, modelUrl, workerUrl].map((url) => ({ url }));

export type PackState =
  | { state: 'checking' }
  /** This address or browser cannot save anything. */
  | { state: 'unsupported' }
  | { state: 'absent' }
  /** Some files are missing, for example after a stopped download. */
  | { state: 'partly' }
  | { state: 'saving'; doneBytes: number; isCheck: boolean }
  | { state: 'saved'; by: 'pack' | 'offline-files'; replaced?: number }
  | { state: 'failed'; reason: StorageErrorCode | 'unreachable' };

type States = Record<PackId, PackState>;

let states: States = { 'dictionary-en': { state: 'checking' }, 'recognition-en': { state: 'checking' } };
const listeners = new Set<() => void>();

function set(id: PackId, state: PackState) {
  states = { ...states, [id]: state };
  for (const listener of listeners) listener();
}

async function look(id: PackId): Promise<PackState> {
  if (!canSavePacks()) return { state: 'unsupported' };
  // Without a connection the list of files is only there when the pack is, too.
  const files = id === 'dictionary-en' ? await dictionaryFiles().catch(() => null) : recognitionFiles;
  if (!files) return { state: 'absent' };
  const { inPack, anywhere } = await countSaved(dictionaryCache, files);
  if (inPack === files.length) return { state: 'saved', by: 'pack' };
  if (anywhere === files.length) return { state: 'saved', by: 'offline-files' };
  return { state: inPack > 0 ? 'partly' : 'absent' };
}

const isSaving = (id: PackId) => states[id].state === 'saving';

/** Looks at what is really there, unless a download is running. */
export async function refreshPacks() {
  await Promise.all(packs.map(async ({ id }) => {
    if (isSaving(id)) return;
    const found = await look(id).catch((): PackState => ({ state: 'absent' }));
    if (!isSaving(id)) set(id, found);
  }));
}

export const getPackStates = () => states;

export function subscribePacks(listener: () => void) {
  if (listeners.size === 0) void refreshPacks();
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

let controller: AbortController | undefined;

/**
 * Saves the dictionary, or checks and repairs a saved one. Goes on when the view that asked is closed.
 * `isFresh` asks for every file again. A lookup that met a damaged file needs this, because asking
 * for that file alone would tell the server where the word is.
 */
export async function saveDictionary({ isFresh = false } = {}): Promise<boolean> {
  const id: PackId = 'dictionary-en';
  if (isSaving(id)) return false;
  const isCheck = states[id].state === 'saved' && !isFresh;
  controller = new AbortController();
  const { signal } = controller;
  set(id, { state: 'saving', doneBytes: 0, isCheck });
  try {
    const files = await dictionaryFiles();
    const { quota, usage } = await navigator.storage.estimate();
    if (!isCheck && quota !== undefined && quota - (usage ?? 0) < packOf(id).bytes * 1.2) {
      set(id, { state: 'failed', reason: 'quota' });
      return false;
    }
    const { replaced } = await savePack(dictionaryCache, files, {
      isFresh, signal, onProgress: (doneBytes) => { if (!signal.aborted) set(id, { state: 'saving', doneBytes, isCheck }); },
    });
    set(id, { state: 'saved', by: 'pack', ...(isCheck && { replaced }) });
    return true;
  } catch (error) {
    if (signal.aborted) {
      set(id, { state: 'checking' });
      await refreshPacks();
      return false;
    }
    const isConnection = error instanceof PackMissingError || error instanceof TypeError;
    set(id, { state: 'failed', reason: isConnection ? 'unreachable' : toStorageError(error).code });
    return false;
  }
}

export const stopSaving = () => controller?.abort();

export async function removeDictionary() {
  await removePack(dictionaryCache);
  set('dictionary-en', { state: 'checking' });
  await refreshPacks();
}
