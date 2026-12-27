import { useSyncExternalStore } from 'react';
import { changePreference, onPreferenceChange, readPreference } from '../storage/preferences';
import { noFilters, sortOrders } from './find-books';
import type { Filters, SortOrder } from './find-books';

export type ViewSettings = {
  view: 'grid' | 'list';
  order: SortOrder;
  /** Kept until the tab is closed, so that coming back from a book finds the same books. */
  filters: Filters;
};

const id = 'library-view';
const listeners = new Set<() => void>();
let settings: ViewSettings = { view: 'grid', order: 'recent', filters: noFilters };
let isLoaded = false;
let loading: Promise<void> | undefined;

function update(change: Partial<ViewSettings>) {
  settings = { ...settings, ...change };
  for (const listener of listeners) listener();
}

function repaired(saved: unknown): Partial<ViewSettings> {
  if (typeof saved !== 'object' || saved === null) return {};
  const { view, order } = saved as Record<string, unknown>;
  return {
    ...((view === 'grid' || view === 'list') && { view }),
    ...(sortOrders.includes(order as SortOrder) && { order: order as SortOrder }),
  };
}

async function load() {
  const saved = await readPreference(id).then(repaired, () => ({}));
  isLoaded = true;
  update(saved);
}

function subscribe(listener: () => void) {
  if (!loading) {
    loading = load();
    onPreferenceChange(id, () => void load());
  }
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Null until the saved choice is known, so that the books are not drawn twice. */
export const useViewSettings = () => useSyncExternalStore(subscribe, () => (isLoaded ? settings : null));

export function changeView(change: Partial<Pick<ViewSettings, 'view' | 'order'>>) {
  update(change);
  // Another tab can have chosen the other one. Not worth a message when it fails: the choice still holds until the tab is closed.
  changePreference(id, (stored) => ({ ...repaired(stored), ...change })).then(update, () => undefined);
}

export const changeFilters = (change: Partial<Filters>) => update({ filters: { ...settings.filters, ...change } });
