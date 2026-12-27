import { result } from './idb';
import { libraryDatabase } from './library-db';
import type { ReadingCoverage } from './library-records';

/** Of every book that had a page on screen long enough. See progress/progress.ts for what follows from it. */
export async function getAllCoverage(): Promise<ReadingCoverage[]> {
  return result((await libraryDatabase()).transaction('coverage').objectStore('coverage').getAll());
}
