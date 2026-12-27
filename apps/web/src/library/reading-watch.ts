import { viewOf } from '../route';
import { holdShared, readingLock } from '../storage/locks';

/** How long background work stays away after the last sign of somebody reading. */
export const quietMs = 10_000;

let lastSign = -Infinity;
/** Set while the other tabs are told that somebody reads here. */
let release: (() => void) | null = null;
let timer: number | undefined;
const isReaderShown = () => viewOf(window.location.hash) === 'reader' && document.visibilityState === 'visible';

/** Whether a page may be turned at any moment, which has to stay smooth. */
export const isSomebodyReading = () => isReaderShown() && performance.now() - lastSign < quietMs;

function letGo() {
  window.clearTimeout(timer);
  release?.();
  release = null;
}

/** Looks again when the last sign is old enough. */
function tellWhile() {
  window.clearTimeout(timer);
  if (isSomebodyReading()) timer = window.setTimeout(tellWhile, quietMs - (performance.now() - lastSign));
  else letGo();
}

function onSign() {
  if (isReaderShown()) lastSign = performance.now();
  if (release) {
    // The tab went to the background, or shows another view.
    if (!isReaderShown()) letGo();
  } else if (isSomebodyReading()) {
    release = holdShared(readingLock);
    tellWhile();
  }
}

/** Call once. Opening a book counts as a sign too. */
export function watchReading() {
  onSign();
  for (const name of ['keydown', 'pointerdown', 'pointermove', 'wheel', 'touchmove', 'hashchange']) {
    window.addEventListener(name, onSign, { capture: true, passive: true });
  }
  document.addEventListener('visibilitychange', onSign);
  // The browser can keep a closed tab and its locks for many seconds.
  window.addEventListener('pagehide', letGo);
}
