/** A word that another view wants to see in the dictionary. In memory only, so no address says what was looked up. */
let wanted: string | null = null;
const listeners = new Set<() => void>();

export function openInDictionary(word: string) {
  wanted = word;
  window.location.hash = '#dictionary';
  for (const listener of listeners) listener();
}

/** The dictionary takes the word once. */
export function takeWord() {
  const word = wanted;
  wanted = null;
  return word;
}

export function onWordWanted(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
