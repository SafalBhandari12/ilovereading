export type ReadingTurn = {
  /** Asks to be the one tab that counts. The tab that counted so far is told to stop. */
  take(): void;
  leave(): void;
};

const lockName = 'reader-reading-time';

/**
 * One person reads one book at a time, so only one tab counts, whatever its book is. The tab that was
 * touched last takes the lock from the other one. The browser frees the lock when a tab dies.
 */
export function readingTurn(onTaken: () => void, onLost: () => void): ReadingTurn {
  const locks = 'locks' in navigator ? navigator.locks : null;
  let release: (() => void) | null = null;

  return {
    take() {
      if (release) return;
      const held = new Promise<void>((resolve) => { release = resolve; });
      const mine = release;
      if (!locks) {
        // Without locks, only the window with the focus counts, and there is never more than one.
        if (document.hasFocus()) onTaken();
        else release = null;
        return;
      }
      locks.request(lockName, { steal: true }, () => {
        if (release === mine) onTaken();
        return held;
      }).catch(() => {
        // Another tab took it. After leave() nobody waits for this any more.
        if (release !== mine) return;
        release = null;
        onLost();
      });
    },
    leave() {
      release?.();
      release = null;
    },
  };
}
