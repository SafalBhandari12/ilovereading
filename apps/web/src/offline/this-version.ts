export const fileGroups = ['app', 'recognition', 'dictionary', 'pictures'] as const;
export type FileGroup = (typeof fileGroups)[number];

/** The build writes this into every page, see build/offline-bundle.ts. Null while developing. */
function read() {
  const note = document.querySelector<HTMLMetaElement>('meta[name="app-build"]');
  if (!note?.content) return null;
  const sizes = (note.dataset.sizes ?? '').split(' ').map(Number);
  return {
    build: note.content,
    sizes: Object.fromEntries(fileGroups.map((group, index) => [group, sizes[index] ?? 0])) as Record<FileGroup, number>,
  };
}

export const thisVersion = read();
export const totalSize = thisVersion ? Object.values(thisVersion.sizes).reduce((sum, size) => sum + size, 0) : 0;
