import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { calmly } from './calmly.ts';

beforeEach(() => { vi.useFakeTimers({ toFake: ['setTimeout', 'performance'] }); });
afterEach(() => { vi.useRealTimers(); });

it('answers at once, then only now and then, and never misses the last call', () => {
  const run = vi.fn();
  const call = calmly(3000, run);
  call();
  vi.advanceTimersByTime(1);
  expect(run).toHaveBeenCalledTimes(1);
  for (let book = 0; book < 100; book += 1) {
    call();
    vi.advanceTimersByTime(100);
  }
  // Ten seconds of changes.
  expect(run).toHaveBeenCalledTimes(4);
  vi.advanceTimersByTime(3000);
  expect(run).toHaveBeenCalledTimes(5);
  vi.advanceTimersByTime(10_000);
  expect(run).toHaveBeenCalledTimes(5);
  call();
  vi.advanceTimersByTime(1);
  expect(run).toHaveBeenCalledTimes(6);
});
