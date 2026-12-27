import { abortable } from '../document/abortable';

type Job = { priority: number; signal: AbortSignal; run: () => Promise<void>; settle: (error?: unknown) => void };

/**
 * Draws one thing at a time, the most urgent first. Two pages with large pictures at once would
 * need twice the memory and neither would be finished sooner.
 */
export class RenderQueue {
  readonly #waiting: Job[] = [];
  #isBusy = false;

  /** Lower numbers come first. Rejects when the signal aborts, and a job that has not begun never does. */
  add(priority: number, signal: AbortSignal, run: () => Promise<void>): Promise<void> {
    return new Promise((resolve, reject) => {
      this.#waiting.push({ priority, signal, run, settle: (error) => (error === undefined ? resolve() : reject(error as Error)) });
      // Everything that one frame asks for is sorted before the first one starts.
      queueMicrotask(() => void this.#next());
    });
  }

  async #next() {
    if (this.#isBusy) return;
    this.#isBusy = true;
    for (let job = this.#take(); job; job = this.#take()) {
      const { signal, run, settle } = job;
      try {
        await abortable(run(), signal);
        settle();
      } catch (error) {
        settle(error ?? new Error('Drawing failed.'));
      }
    }
    this.#isBusy = false;
  }

  #take(): Job | undefined {
    for (let index = this.#waiting.length - 1; index >= 0; index -= 1) {
      const job = this.#waiting[index]!;
      if (!job.signal.aborted) continue;
      this.#waiting.splice(index, 1);
      job.settle(job.signal.reason);
    }
    if (this.#waiting.length === 0) return undefined;
    const first = this.#waiting.reduce((best, job) => (job.priority < best.priority ? job : best));
    this.#waiting.splice(this.#waiting.indexOf(first), 1);
    return first;
  }
}
