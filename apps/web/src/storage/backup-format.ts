import type { Method } from './backup-zip-format';
import { BackupError } from './backup-error';
import { isLogicalId } from './logical-id';

/** Raise this when an older app could no longer read a new backup correctly. See docs/adr/0017-backup-format.md. */
export const formatVersion = 1;
export const formatName = 'offline-reader-backup';
/** Says which app wrote a backup. For people who help with a problem, never for a decision. */
export const appVersion = '0.7.0';

/** In this order, because later records point at earlier ones. */
export const recordKinds = [
  'books', 'collections', 'tags', 'details', 'annotations', 'positions', 'sessions', 'coverage', 'corrections', 'preferences', 'assets',
] as const;
export type RecordKind = (typeof recordKinds)[number];

export type ManifestEntry = { path: string; size: number; sha256: string };
export type Manifest = {
  format: typeof formatName;
  formatVersion: number;
  appVersion: string;
  createdAt: number;
  /** Without it, the text of the books is prepared again after a restore. */
  hasPages: boolean;
  counts: Record<RecordKind, number>;
  /** Fingerprints of books whose PDF was missing or damaged on the device. */
  missingOriginals: string[];
  entries: ManifestEntry[];
};

export const manifestPath = 'manifest.json';
export const readmePath = 'README.txt';
export const recordsPath = (kind: RecordKind) => `records/${kind}.jsonl`;
export const originalPath = (sha256: string) => `originals/${sha256}.pdf`;
export const pagesPath = (bookId: string) => `pages/${bookId}.jsonl`;
export const assetPath = (id: string) => `assets/${id}`;

/** What a path of the archive is. Undefined for everything a backup of this app never has. */
export type EntryKind = { kind: 'manifest' | 'readme' } | { kind: 'records'; of: RecordKind } | { kind: 'original' | 'pages' | 'asset'; id: string };

export function kindOfPath(path: string): EntryKind | undefined {
  if (path === manifestPath) return { kind: 'manifest' };
  if (path === readmePath) return { kind: 'readme' };
  const of = recordKinds.find((kind) => recordsPath(kind) === path);
  if (of) return { kind: 'records', of };
  const [, folder, id = ''] = /^(originals|pages|assets)\/([0-9a-f-]+)(?:\.pdf|\.jsonl)?$/.exec(path) ?? [];
  if (folder === 'originals' && isSha256(id) && path === originalPath(id)) return { kind: 'original', id };
  if (folder === 'pages' && isLogicalId(id) && path === pagesPath(id)) return { kind: 'pages', id };
  if (folder === 'assets' && isLogicalId(id) && path === assetPath(id)) return { kind: 'asset', id };
  return undefined;
}

export const isSha256 = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);

/** Far above any real library, and low enough that a hostile file cannot fill the memory. */
export const limits = {
  zip: { entries: 200_000, directoryBytes: 64 * 1024 * 1024 },
  manifestBytes: 64 * 1024 * 1024,
  /** All record files together. They are held in memory. */
  recordBytes: 256 * 1024 * 1024,
  recordLineBytes: 8 * 1024 * 1024,
  pageLineBytes: 32 * 1024 * 1024,
  /** Of one book. Prepared pages are read one at a time. */
  pagesBytes: 4 * 1024 * 1024 * 1024 - 1,
  pagesPerBook: 100_000,
  assetBytes: 64 * 1024 * 1024,
} as const;

const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

/** Rebuilds the manifest from checked values. Anything else in it is ignored. */
export function readManifest(text: string): Manifest {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch (cause) {
    throw new BackupError('damaged', { cause });
  }
  const fields = (typeof value === 'object' && value !== null ? value : {}) as Partial<Record<keyof Manifest, unknown>>;
  if (fields.format !== formatName || !isCount(fields.formatVersion) || fields.formatVersion < 1) throw new BackupError('not-a-backup');
  if (fields.formatVersion > formatVersion) throw new BackupError('newer');
  const { counts, missingOriginals, entries } = fields;
  if (!isCount(fields.createdAt) || fields.createdAt > 8.64e15 || typeof fields.hasPages !== 'boolean' || typeof fields.appVersion !== 'string'
    || !Array.isArray(entries) || !Array.isArray(missingOriginals) || !missingOriginals.every(isSha256)
    || typeof counts !== 'object' || counts === null) throw new BackupError('damaged');
  return {
    format: formatName,
    formatVersion: fields.formatVersion,
    appVersion: fields.appVersion.slice(0, 40),
    createdAt: fields.createdAt,
    hasPages: fields.hasPages,
    counts: Object.fromEntries(recordKinds.map((kind) => {
      const count = (counts as Record<string, unknown>)[kind];
      if (!isCount(count)) throw new BackupError('damaged');
      return [kind, count];
    })) as Record<RecordKind, number>,
    missingOriginals,
    entries: entries.map((entry: Partial<ManifestEntry> | null): ManifestEntry => {
      if (typeof entry?.path !== 'string' || !isCount(entry.size) || !isSha256(entry.sha256)) throw new BackupError('damaged');
      return { path: entry.path, size: entry.size, sha256: entry.sha256 };
    }),
  };
}

/** The most one entry may unpack to. */
export function sizeLimit(kind: EntryKind, method: Method) {
  switch (kind.kind) {
    case 'manifest': return limits.manifestBytes;
    case 'readme': return 64 * 1024;
    case 'records': return limits.recordBytes;
    case 'pages': return limits.pagesBytes;
    case 'asset': return limits.assetBytes;
    // An original is never compressed, so it cannot be larger than the archive.
    case 'original': return method === 0 ? Infinity : 0;
  }
}
