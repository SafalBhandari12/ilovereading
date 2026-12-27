import type { Locator } from './document/model';
import { bookHash } from './route';

/** A place another part of the app wants to show. In memory only, so no address says what was read. */
export type WantedPlace = {
  locator: Locator;
  /** The words of a search result, which are marked at their place. */
  isMatch: boolean;
};
let wanted: WantedPlace & { bookId: string } | null = null;
/** A PDF to read without storing it. */
let unstored: File | null = null;
const placeListeners = new Set<() => void>();
const fileListeners = new Set<() => void>();

/** Opens a book at a place, for example from a search result or a note. */
export function goToPlace(bookId: string, locator: Locator, isMatch = false) {
  wanted = { bookId, locator, isMatch };
  window.location.hash = bookHash(bookId);
  // An open book gets no new address.
  for (const listener of placeListeners) listener();
}

/** The reader takes the place once. */
export function takePlace(bookId: string): WantedPlace | null {
  if (wanted?.bookId !== bookId) return null;
  const place = wanted;
  wanted = null;
  return place;
}

export function onPlaceWanted(listener: () => void) {
  placeListeners.add(listener);
  return () => { placeListeners.delete(listener); };
}

/** Opens a PDF in the reader without storing anything of it. It is gone when the book is closed. */
export function readOnce(file: File) {
  unstored = file;
  window.location.hash = bookHash(null);
  for (const listener of fileListeners) listener();
}

/** The reader takes the file once. */
export function takeFile(): File | null {
  const file = unstored;
  unstored = null;
  return file;
}

export function onFileWanted(listener: () => void) {
  fileListeners.add(listener);
  return () => { fileListeners.delete(listener); };
}
