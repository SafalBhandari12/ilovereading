import { announce } from '../storage/changes';
import { readPreference, savePreference } from '../storage/preferences';

export const idleChoices = [1, 2, 5, 10, 15, 30] as const;
export const defaultIdleMinutes = 5;

const id = 'reading-time';

export async function readIdleMinutes(): Promise<number> {
  const saved = await readPreference(id);
  const minutes = typeof saved === 'object' && saved !== null && 'idleMinutes' in saved ? saved.idleMinutes : null;
  return idleChoices.find((choice) => choice === minutes) ?? defaultIdleMinutes;
}

export async function saveIdleMinutes(idleMinutes: number) {
  await savePreference(id, { idleMinutes });
  announce({ kind: 'progress', bookId: null });
}
