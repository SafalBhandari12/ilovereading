import { describe, expect, it } from 'vitest';
import { decodingRate, levelFor, seamlessLoop, soundLimits } from './own-sound';

const wave = (length: number, turns: number) => Float32Array.from({ length }, (_, at) => Math.sin((at / length) * Math.PI * 2 * turns));

describe('looping a file', () => {
  it('joins the end to the beginning without a jump', () => {
    // 10.4 turns, so playing the file again would jump from one height to another.
    const samples = wave(10_000, 10.4);
    const loop = seamlessLoop(samples, 1000);
    expect(loop).toHaveLength(9000);
    const usual = Math.max(...samples.slice(1).map((value, at) => Math.abs(value - (samples[at] ?? 0))));
    expect(Math.abs((samples[0] ?? 0) - (samples.at(-1) ?? 0))).toBeGreaterThan(usual * 20);
    expect(Math.abs((loop[0] ?? 0) - (loop.at(-1) ?? 0))).toBeLessThan(usual * 1.5);
    expect(Math.max(...loop.map(Math.abs))).toBeLessThan(1.45);
  });

  it('leaves the middle as it was', () => {
    const samples = wave(4000, 3);
    expect(seamlessLoop(samples, 500).slice(500)).toEqual(samples.slice(500, 3500));
  });
});

describe('levels and memory', () => {
  it('lowers loud files and raises quiet ones only a little', () => {
    const loud = wave(48_000, 440);
    expect(levelFor([loud]) * 0.707).toBeCloseTo(0.06, 2);
    expect(levelFor([loud.map((value) => value / 1000)])).toBe(4);
    expect(levelFor([new Float32Array(100)])).toBe(1);
    // One loud clap in a quiet file must not clip.
    const clap = new Float32Array(48_000);
    clap[5] = 1;
    expect(levelFor([clap])).toBeLessThanOrEqual(0.7);
  });

  it('keeps the longest file below 60 MB', () => {
    expect(decodingRate(30)).toBe(44_100);
    expect(decodingRate(soundLimits.seconds) * soundLimits.seconds * 2 * 4).toBeLessThan(60_000_000);
  });
});
