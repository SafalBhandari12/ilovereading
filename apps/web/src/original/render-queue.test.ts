import { describe, expect, it } from 'vitest';
import { pixelSize } from './draw-page';
import { RenderQueue } from './render-queue';

const never = new AbortController().signal;

describe('the queue', () => {
  it('runs one job at a time, the most urgent first', async () => {
    const queue = new RenderQueue();
    const seen: string[] = [];
    let running = 0;
    const job = (name: string) => async () => {
      running += 1;
      expect(running).toBe(1);
      seen.push(name);
      await Promise.resolve();
      running -= 1;
    };
    await Promise.all([queue.add(1000, never, job('small')), queue.add(1, never, job('next')), queue.add(0, never, job('this'))]);
    expect(seen).toEqual(['this', 'next', 'small']);
  });

  it('never starts what is no longer wanted, and goes on after a job that hangs or fails', async () => {
    const queue = new RenderQueue();
    const [hangs, gone] = [new AbortController(), new AbortController()];
    const started: string[] = [];
    const stuck = queue.add(0, hangs.signal, () => { started.push('stuck'); return new Promise(() => undefined); });
    const unwanted = queue.add(1, gone.signal, async () => { started.push('unwanted'); });
    const broken = queue.add(2, never, async () => { throw new Error('broken'); });
    const last = queue.add(3, never, async () => { started.push('last'); });
    gone.abort();
    await Promise.resolve();
    hangs.abort();
    await expect(stuck).rejects.toThrow();
    await expect(unwanted).rejects.toThrow();
    await expect(broken).rejects.toThrow('broken');
    await last;
    expect(started).toEqual(['stuck', 'last']);
  });
});

describe('pixels of a canvas', () => {
  it('follow the screen up to a limit', () => {
    expect(pixelSize(400, 500, 2, 5_000_000)).toEqual({ width: 800, height: 1000, isSharp: true });
    expect(pixelSize(400, 500, 5, 5_000_000)).toEqual({ width: 1200, height: 1500, isSharp: true });
    const large = pixelSize(4000, 6000, 2, 5_000_000);
    expect(large.isSharp).toBe(false);
    expect(large.width * large.height).toBeLessThanOrEqual(5_010_000);
    const long = pixelSize(200, 9000, 1, 5_000_000);
    expect(long.height).toBeLessThanOrEqual(4096);
    expect(long.isSharp).toBe(false);
  });
});
