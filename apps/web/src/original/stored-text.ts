import type { SourcePage, TextRun } from '../document/model';
import type { Direction } from './page-text';

/** A word or line on the unrotated page, in points, with the corner where its first letter stands. */
export type PlacedRun = {
  run: TextRun;
  text: string;
  left: number;
  top: number;
  length: number;
  thickness: number;
  direction: Direction;
  endsLine: boolean;
};

const directions = [0, 90, 180, 270] as const;

type Rect = { left: number; top: number; right: number; bottom: number };

const rectOf = ({ bbox }: TextRun, { width, height }: SourcePage): Rect => ({
  left: bbox[0] * width, top: bbox[1] * height, right: bbox[2] * width, bottom: bbox[3] * height,
});

/** How far along a direction the second box comes after the first, and how far it is off its line. */
function step(a: Rect, b: Rect, direction: Direction) {
  const x = (b.left + b.right - a.left - a.right) / 2;
  const y = (b.top + b.bottom - a.top - a.bottom) / 2;
  switch (direction) {
    case 0: return { along: x, off: Math.abs(y) };
    case 90: return { along: y, off: Math.abs(x) };
    case 180: return { along: -x, off: Math.abs(y) };
    case 270: return { along: -y, off: Math.abs(x) };
  }
}

const thicknessOf = ({ left, top, right, bottom }: Rect, direction: Direction) => (
  direction % 180 === 0 ? bottom - top : right - left
);

/** Recognized words carry no direction, but the next word of a line shows which way it runs. */
function readingDirection(page: SourcePage, rects: readonly Rect[]): Direction {
  const votes = new Map<Direction, number>();
  for (let index = 1; index < rects.length; index += 1) {
    const [a, b] = [rects[index - 1]!, rects[index]!];
    for (const direction of directions) {
      const { along, off } = step(a, b, direction);
      if (along > 0 && off < thicknessOf(a, direction) / 2 && along < 20 * thicknessOf(a, direction)) {
        votes.set(direction, (votes.get(direction) ?? 0) + 1);
      }
    }
  }
  const [best] = [...votes].sort((a, b) => b[1] - a[1]);
  // A single word: text usually stands upright once the page has its own rotation.
  return best?.[0] ?? directions[((360 - (page.rotation ?? 0)) % 360) / 90]!;
}

function corner({ left, top, right, bottom }: Rect, direction: Direction) {
  switch (direction) {
    case 0: return { left, top };
    case 90: return { left: right, top };
    case 180: return { left: right, top: bottom };
    case 270: return { left, top: bottom };
  }
}

/** Where the text of a stored page has to lie so that it covers its words. */
export function placeRuns(page: SourcePage): PlacedRun[] {
  const runs = page.runs.filter(({ text }) => text.trim());
  const recognized = runs.filter(({ origin }) => origin === 'ocr').map((run) => rectOf(run, page));
  const common = readingDirection(page, recognized);
  return runs.map((run, index) => {
    const rect = rectOf(run, page);
    const direction = run.origin === 'ocr' ? common : directions[Math.round((run.angle ?? 0) / 90) % 4]!;
    const thickness = thicknessOf(rect, direction);
    const next = runs[index + 1];
    const { along, off } = next ? step(rect, rectOf(next, page), direction) : { along: 0, off: 0 };
    return {
      run,
      text: run.text.trim(),
      ...corner(rect, direction),
      length: direction % 180 === 0 ? rect.right - rect.left : rect.bottom - rect.top,
      thickness,
      direction,
      endsLine: !next || along <= 0 || off > thickness / 2,
    };
  });
}
