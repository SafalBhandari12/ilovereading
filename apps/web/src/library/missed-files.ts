import { useSyncExternalStore } from 'react';
import type { Recovery } from '../storage/recover';
import { namesWithout, takeWaitingNames } from '../storage/waiting-files';

/** Files that were still waiting when the app was closed. In memory only from here on. */
let missed: readonly string[] = [];
let hasLooked = false;
const listeners = new Set<() => void>();

function set(names: readonly string[]) {
  missed = names;
  for (const listener of listeners) listener();
}

export const useMissedFiles = () => useSyncExternalStore((listener) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}, () => missed);

/** Looks once after the start. What was cut off in the middle of its copy is said elsewhere. */
export async function lookForMissedFiles({ discarded }: Recovery) {
  if (hasLooked) return;
  hasLooked = true;
  const names = await takeWaitingNames().catch(() => []);
  set(namesWithout(names, discarded));
}

export const dismissMissedFiles = () => set([]);

/** They were chosen again, in whatever way. */
export function forgetMissedFiles(names: readonly string[]) {
  if (missed.length > 0) set(namesWithout(missed, names));
}
