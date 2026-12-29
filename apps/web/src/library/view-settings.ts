import { useSyncExternalStore } from 'react';
import { readPreference, savePreference } from '../storage/preferences';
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
/** One write after the other, so that a quick second choice starts from the first. */
let saving: Promise<void> = Promise.resolve();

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

function subscribe(listener: () => void) {
  loading ??= readPreference(id).then(repaired, () => ({})).then((saved) => {
    isLoaded = true;
    update(saved);
  });
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** Null until the saved choice is known, so that the books are not drawn twice. */
export const useViewSettings = () => useSyncExternalStore(subscribe, () => (isLoaded ? settings : null));

export function changeView(change: Partial<Pick<ViewSettings, 'view' | 'order'>>) {
  update(change);
  // Another tab can have chosen the other one. Not worth a message when it fails: the choice still holds until the tab is closed.
  saving = saving.then(async () => savePreference(id, { ...repaired(await readPreference(id)), ...change })).catch(() => undefined);
}

export const changeFilters = (change: Partial<Filters>) => update({ filters: { ...settings.filters, ...change } });
