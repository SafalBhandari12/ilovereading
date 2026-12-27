/** Runs at once after a quiet time. During a long row of calls it runs once in a while, and once more after the last. */
export function calmly(ms: number, run: () => void) {
  let last = -Infinity;
  let isPlanned = false;
  return () => {
    if (isPlanned) return;
    isPlanned = true;
    setTimeout(() => {
      isPlanned = false;
      last = performance.now();
      run();
    }, Math.max(0, last + ms - performance.now()));
  };
}

/** Hundreds of books can become searchable in a row, and each new search takes a moment. */
export const refreshMs = 3000;
