import { describe, expect, it } from 'vitest';
import { arcAt, foldAt, placeAt, progressAt, reachable } from './turn-fold';

const size = { width: 500, height: 700 };

/** Where a point of the back lands. On the back, x counts away from the spine to the left. */
function backPoint({ back }: NonNullable<ReturnType<typeof foldAt>>, x: number, y: number) {
  const [cos, sin] = [Math.cos(back.angle), Math.sin(back.angle)];
  return { x: x * cos - y * sin + back.x, y: x * sin + y * cos + back.y };
}

describe('the turning leaf', () => {
  it('lies flat at both ends', () => {
    expect(foldAt({ x: 500, y: 700 }, 'bottom', size)).toBeNull();
    const turned = foldAt({ x: -500, y: 700 }, 'bottom', size)!;
    expect(turned.at.x).toBeCloseTo(0);
    expect(backPoint(turned, -500, 0)).toEqual({ x: expect.closeTo(-500), y: expect.closeTo(0) });
    expect(backPoint(turned, 0, 700)).toEqual({ x: expect.closeTo(0), y: expect.closeTo(700) });
  });

  it('holds its corner under the finger and stays bound at the spine', () => {
    for (const corner of ['top', 'bottom'] as const) {
      for (let x = 490; x > -500; x -= 45) {
        const y = corner === 'bottom' ? 640 : 60;
        const wanted = reachable({ x, y }, corner, size);
        const fold = foldAt({ x, y }, corner, size)!;
        const lifted = backPoint(fold, -500, corner === 'bottom' ? 700 : 0);
        expect(lifted.x).toBeCloseTo(wanted.x);
        expect(lifted.y).toBeCloseTo(wanted.y);
        // Neither end of the spine lies beyond the fold.
        for (const end of [0, 700]) {
          const beyond = (0 - fold.at.x) * Math.cos(fold.angle) + (end - fold.at.y) * Math.sin(fold.angle);
          expect(beyond).toBeLessThan(0.001);
        }
      }
    }
  });

  it('knows how far the turn is and rises in the middle only', () => {
    for (const progress of [0, 0.25, 0.5, 1]) expect(progressAt(placeAt(progress, 500), 500)).toBeCloseTo(progress);
    expect(arcAt(500, size)).toBe(0);
    expect(arcAt(-500, size)).toBeCloseTo(0);
    expect(arcAt(0, size)).toBeGreaterThan(50);
  });
});
