import { describe, expect, it } from 'vitest';
import { StorageError } from '../storage/errors';
import type { ReadingUpdate } from '../storage/sessions';
import { beatMs } from './reading-clock';
import { checkpointMs, createTracker } from './reading-tracker';

const noon = Date.parse('2026-12-26T12:00:00Z');

function book(save: (update: ReadingUpdate) => Promise<void> = async () => undefined) {
  const time = { steady: 0, wall: noon };
  const updates: ReadingUpdate[] = [];
  const problems: unknown[] = [];
  const tracker = createTracker(100, {
    now: () => ({ ...time }), timeZone: () => 'UTC', idleMs: () => 300_000,
    save: async (update) => { await save(update); updates.push(update); },
    onSaved: (error) => { if (error) problems.push(error); },
  });
  const move = (ms: number) => { time.steady += ms; time.wall += ms; };
  return {
    tracker, updates, problems, move,
    read(ms: number) { for (let passed = 0; passed < ms; passed += beatMs) { move(beatMs); tracker.beat(); } },
    total: () => updates.flatMap(({ stretches }) => stretches).reduce((sum, { from, to }) => sum + to - from, 0),
    pages: () => updates.flatMap(({ pages }) => pages),
  };
}

describe('tracking a book', () => {
  it('saves regularly and at the end, each moment once', async () => {
    const { tracker, read, move, total, updates } = book();
    tracker.start();
    read(checkpointMs);
    await new Promise((resolve) => { setTimeout(resolve); });
    expect(total()).toBe(checkpointMs);
    read(10_000);
    move(1500);
    await tracker.stop();
    expect(updates).toHaveLength(2);
    expect(total()).toBe(checkpointMs + 11_500);
  });

  it('gives the time to the pages that were on screen', async () => {
    const { tracker, read, move, pages } = book();
    tracker.start();
    tracker.setPages([3]);
    read(10_000);
    tracker.setPages([99]);
    move(2000);
    tracker.setPages([4, 5]);
    read(10_000);
    await tracker.stop();
    // Page 99 was only passed, and two pages side by side share ten seconds.
    expect(pages()).toEqual([[3, 4]]);
  });

  it('adds up the time of a page that is left and seen again', async () => {
    const { tracker, read, pages } = book();
    tracker.start();
    for (const page of [7, 8, 7]) { tracker.setPages([page]); read(5000); }
    await tracker.stop();
    expect(pages()).toEqual([[7, 8]]);
  });

  it('counts up to the idle time and goes on with the next touch', async () => {
    const { tracker, read, total } = book();
    tracker.start();
    read(600_000);
    tracker.use();
    read(10_000);
    await tracker.stop();
    expect(total()).toBe(310_000);
  });

  it('leaves out what another tab may have counted', async () => {
    const { tracker, read, move, total } = book();
    tracker.start();
    read(10_000);
    move(4000);
    await tracker.stop(true);
    expect(total()).toBe(10_000);
  });

  it('keeps what could not be saved for the next try', async () => {
    let isFull = true;
    const { tracker, read, total, problems, pages } = book(async () => { if (isFull) throw new StorageError('quota'); });
    tracker.setPages([0]);
    tracker.start();
    read(checkpointMs);
    await tracker.flush();
    expect(problems.length).toBeGreaterThan(0);
    isFull = false;
    read(5000);
    await tracker.stop();
    expect(total()).toBe(checkpointMs + 5000);
    expect(pages()).toEqual([[0, 1]]);
  });

  it('gives up when the book was deleted', async () => {
    let calls = 0;
    const { tracker, read } = book(async () => { calls += 1; throw new StorageError('deleted'); });
    tracker.start();
    read(checkpointMs * 3);
    await tracker.stop();
    expect(calls).toBe(1);
  });

  it('starts from nothing when the history is deleted, and stores the chapters again', async () => {
    const { tracker, read, total, pages, updates } = book();
    tracker.setChapters([[0, 10]]);
    tracker.start();
    await tracker.flush();
    tracker.setPages([3]);
    read(12_000);
    tracker.forget();
    await tracker.flush();
    expect(total()).toBe(0);
    expect(pages()).toEqual([]);
    // The page has to be read again, also when it was read for the most part before.
    read(5000);
    await tracker.flush();
    expect(total()).toBe(5000);
    expect(pages()).toEqual([]);
    expect(updates.at(-1)).toMatchObject({ chapters: [[0, 10]] });
    read(5000);
    await tracker.stop();
    expect(pages()).toEqual([[3, 4]]);
  });

  it('does not write again what failed before the history was deleted', async () => {
    let fail: () => void = () => undefined;
    let isFirst = true;
    const { tracker, read, total } = book(() => {
      if (!isFirst) return Promise.resolve();
      isFirst = false;
      return new Promise((_, reject) => { fail = () => reject(new StorageError('quota')); });
    });
    tracker.start();
    read(5000);
    const saving = tracker.flush();
    await Promise.resolve();
    tracker.forget();
    fail();
    await saving;
    await tracker.stop();
    expect(total()).toBe(0);
  });
});
