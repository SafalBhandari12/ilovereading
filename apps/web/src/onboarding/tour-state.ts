import { useSyncExternalStore } from 'react';
import { changePreference, onPreferenceChange, readPreference } from '../storage/preferences';

export type TourState = {
  /** `new` until the reader has started or declined it. */
  status: 'new' | 'left' | 'done';
  /** Where to go on, from 0. */
  step: number;
};

const id = 'onboarding';
const version = 1;
const listeners = new Set<() => void>();
let state: TourState | null = null;
let loading: Promise<void> | undefined;

function show(next: TourState) {
  state = next;
  for (const listener of listeners) listener();
}

export function repaired(saved: unknown): TourState {
  const { status, step } = (typeof saved === 'object' && saved !== null ? saved : {}) as Record<string, unknown>;
  return {
    status: status === 'left' || status === 'done' ? status : 'new',
    step: typeof step === 'number' && Number.isInteger(step) && step > 0 ? step : 0,
  };
}

function subscribe(listener: () => void) {
  if (!loading) {
    loading = readPreference(id).then(repaired, () => repaired(null)).then((saved) => { if (!state) show(saved); });
    // An offer that was answered in another tab goes here too. A tour that is open keeps its own step.
    onPreferenceChange(id, () => { readPreference(id).then((saved) => show(repaired(saved)), () => undefined); });
  }
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Null until the saved state is known. */
export const useTourState = () => useSyncExternalStore(subscribe, () => state);

export function saveTour(next: TourState) {
  show(next);
  // Not worth a message. The worst that can happen is that the tour is offered once more.
  changePreference(id, () => ({ version, ...next })).catch(() => undefined);
}
