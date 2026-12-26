/** Enough pages to know a running title and the size of the text. */
const firstPart = 12;
/** Later than this, the finished text is so close that another part only delays it. */
const lastShare = 0.75;
/** A book without scans is read so fast that most of its parts would be replaced before anyone sees them. */
const quietMs = 10_000;

/**
 * Whether the pages read so far should become readable now. Each part holds at least twice the pages of
 * the one before, so all of them together cost no more than the finished text.
 */
export function isPartWorthwhile({ pagesRead, pageCount, builtPages, msSinceLast }: {
  pagesRead: number;
  pageCount: number;
  /** Pages of the last part. 0 before the first one. */
  builtPages: number;
  msSinceLast: number;
}) {
  if (pagesRead > pageCount * lastShare) return false;
  return builtPages === 0 ? pagesRead >= firstPart : pagesRead >= builtPages * 2 && msSinceLast >= quietMs;
}
