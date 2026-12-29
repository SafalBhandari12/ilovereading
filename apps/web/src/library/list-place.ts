import { bookOf, detailsOf } from '../route';

/** Where the list was left for a book, so that the way back leads to the same place. */
type Left = {
  id: string | null;
  /** The upper edge of the book in the window. Null when the list was not seen before. */
  top: number | null;
  scrollY: number;
  /** All books that were shown, to find the next one when this one is deleted. */
  order: readonly string[];
  /** After reading, the book can stand elsewhere in the list. Then the list stays where it was. */
  wasRead: boolean;
};

let left: Left | null = null;

/** The link to the details, which is there in both views of the list. */
const linkTo = (id: string) => document.querySelector<HTMLElement>(`.library-books a[href="#library/${CSS.escape(id)}"]`);

/** Any other view ends the way back. */
function onHashChange() {
  const { hash } = window.location;
  if (left && bookOf(hash) === left.id) left.wasRead = true;
  else if (left && detailsOf(hash) !== left.id && !/^#?(library)?$/.test(hash)) left = null;
}

function leave(next: Left) {
  left = next;
  window.removeEventListener('hashchange', onHashChange);
  window.addEventListener('hashchange', onHashChange);
}

/** Call while the list is still in the page. */
export function leaveList(order: readonly string[]) {
  const { hash } = window.location;
  const id = detailsOf(hash) ?? bookOf(hash);
  if (id) leave({ id, top: linkTo(id)?.getBoundingClientRect().top ?? null, scrollY: window.scrollY, order, wasRead: bookOf(hash) !== null });
}

/** The details of a book, perhaps opened by their address. */
export function showDetails(id: string) {
  if (left?.id !== id) leave({ id, top: null, scrollY: 0, order: [], wasRead: false });
}

/** The way back leads to the book after a deleted one, or before it. */
export function leaveDeleted(id: string) {
  if (left?.id !== id) return;
  const at = left.order.indexOf(id);
  left.id = left.order[at + 1] ?? left.order[at - 1] ?? null;
}

/** Books out of sight have a guessed height until they are drawn, so a few frames are needed. */
function align(link: HTMLElement, top: number, frames = 10) {
  window.scrollBy(0, link.getBoundingClientRect().top - top);
  if (frames > 0) window.requestAnimationFrame(() => { if (link.isConnected) align(link, top, frames - 1); });
}

/** Call when the list is there again. `onNone` runs when it has no such book any more. */
export function returnToList(onNone: () => void) {
  if (!left) return;
  const { id, top, scrollY, wasRead } = left;
  left = null;
  if (wasRead) {
    window.scrollTo(0, scrollY);
    // Where it can be opened again, in the list or among the books that were begun.
    [...document.querySelectorAll<HTMLElement>(`.library h3 a[href="#reader/${CSS.escape(id ?? '')}"]`)].find((link) => {
      const { top: from, bottom } = link.getBoundingClientRect();
      return from >= 0 && bottom <= window.innerHeight;
    })?.focus({ preventScroll: true });
    return;
  }
  const link = id === null ? null : linkTo(id);
  if (!link) return onNone();
  if (top === null) link.scrollIntoView({ block: 'center' });
  else align(link, top);
  link.focus({ preventScroll: true });
}
