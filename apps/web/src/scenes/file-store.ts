/**
 * Where pictures and sounds of the user are kept. The storage module provides the real one.
 * `get` resolves to null when the file is gone, for example after the browser cleared its storage.
 */
export type SceneFileStore = {
  put(id: string, file: Blob): Promise<void>;
  get(id: string): Promise<Blob | null>;
  remove(id: string): Promise<void>;
};

/** For tests and the demo page. Forgets everything with the tab. */
export function memoryFileStore(): SceneFileStore & { ids(): string[] } {
  const files = new Map<string, Blob>();
  return {
    put: async (id, file) => { files.set(id, file); },
    get: async (id) => files.get(id) ?? null,
    remove: async (id) => { files.delete(id); },
    ids: () => [...files.keys()],
  };
}
