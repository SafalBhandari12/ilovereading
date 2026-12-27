import { readPreference, savePreference } from './preferences';

/** How often work at one place may end the tab before that book is left alone. */
const maxAttempts = 3;
/** Entries of deleted books are pushed out by newer ones. */
const maxEntries = 100;
/** In `localStorage`, because a page that is closed has no time for the database. Only ids, and gone at the next attempt. */
const leftKey = 'reader-left-work';

type Attempt = { id: string; place: number; count: number };
type Work = { job: string; id: string };

let running: Work | null = null;

async function readAttempts(job: string): Promise<Attempt[]> {
  const saved = await readPreference(job);
  return Array.isArray(saved) ? saved as Attempt[] : [];
}

/** Notes that the reader has left while work was running, or takes that back. Without such a store every end counts. */
function noteLeft(work: Work | null) {
  try {
    if (work) window.localStorage.setItem(leftKey, JSON.stringify(work));
    else window.localStorage.removeItem(leftKey);
  } catch {
    // The browser blocks it.
  }
}

/** The end of a tab that was closed, reloaded or put aside says nothing about the book. */
async function forgiveLeft() {
  let left: Work | null = null;
  try {
    left = JSON.parse(window.localStorage.getItem(leftKey) ?? 'null') as Work | null;
  } catch {
    // Blocked, or not what was written here.
  }
  if (!left) return;
  const { job, id } = left;
  await savePreference(job, (await readAttempts(job)).map((attempt) => (attempt.id === id ? { ...attempt, count: attempt.count - 1 } : attempt)));
  noteLeft(null);
}

const isHidden = () => document.visibilityState === 'hidden';
let isWatching = false;

function watchLeaving() {
  if (isWatching) return;
  isWatching = true;
  window.addEventListener('pagehide', () => { if (running) noteLeft(running); });
  // A phone ends a tab in the background without another word.
  const onChange = () => { if (running) noteLeft(isHidden() ? running : null); };
  document.addEventListener('visibilitychange', onChange);
  window.addEventListener('pageshow', onChange);
}

/**
 * Remembers what background work has begun, because a PDF that crashes the tab would be opened again
 * at every start. False when the tab ended at the same place too often without getting any further. Only
 * one tab does such work at a time.
 */
export async function beginAttempt(job: string, id: string, place: number): Promise<boolean> {
  watchLeaving();
  await forgiveLeft();
  const attempts = await readAttempts(job);
  const last = attempts.find((attempt) => attempt.id === id);
  const count = last?.place === place ? last.count + 1 : 1;
  if (count > maxAttempts) return false;
  await savePreference(job, [...attempts.filter((attempt) => attempt !== last), { id, place, count }].slice(-maxEntries));
  running = { job, id };
  if (isHidden()) noteLeft(running);
  return true;
}

/** Call when the work ended in any way that could still be noticed. */
export async function endAttempt(job: string, id: string): Promise<void> {
  await savePreference(job, (await readAttempts(job)).filter((attempt) => attempt.id !== id)).catch(() => undefined);
  if (running) noteLeft(null);
  running = null;
}
