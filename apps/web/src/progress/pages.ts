/** Zero-based pages of the PDF, end exclusive. */
export type PageInterval = [start: number, end: number];

/** Sorted, without overlaps, and joined where they touch. */
export function mergeIntervals(intervals: readonly PageInterval[]): PageInterval[] {
  const merged: PageInterval[] = [];
  for (const [start, end] of [...intervals].filter(([start, end]) => end > start).sort((a, b) => a[0] - b[0])) {
    const last = merged.at(-1);
    if (last && start <= last[1]) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }
  return merged;
}

export const pagesAsIntervals = (pages: Iterable<number>) => mergeIntervals([...pages].map((page): PageInterval => [page, page + 1]));

const within = ([start, end]: PageInterval, [from, to]: PageInterval) => Math.max(0, Math.min(end, to) - Math.max(start, from));

/** How many pages of a range were read. The intervals have to be merged. */
export const countPages = (read: readonly PageInterval[], range: PageInterval = [0, Infinity]) => (
  read.reduce((sum, interval) => sum + within(interval, range), 0)
);
