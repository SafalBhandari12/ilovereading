/** All places are measured from the top of the spine. The turning leaf lies between 0 and `width` before the turn. */
export type Point = { x: number; y: number };
export type LeafSize = { width: number; height: number };
/** The corner that is lifted. */
export type Corner = 'top' | 'bottom';

export type Fold = {
  /** A point on the fold, and the direction from the spine side across it, in radians. */
  at: Point;
  angle: number;
  /** Where the back of the leaf lies. It turns around the top of the spine by `angle` and moves by `x` and `y`. */
  back: { angle: number; x: number; y: number };
};

/** 0 while the leaf lies on its own side, 1 when it is turned over. */
export const progressAt = (x: number, width: number) => Math.min(1, Math.max(0, (width - x) / (2 * width)));
export const placeAt = (progress: number, width: number) => width * (1 - 2 * progress);

/** How high the corner rises on its way over. A narrow page rises less, or it would leave the screen. */
export function arcAt(x: number, { width, height }: LeafSize) {
  return Math.sin(Math.PI * progressAt(x, width)) * Math.min(width * 0.3, height * 0.16);
}

function within(point: Point, centre: Point, radius: number): Point {
  const [dx, dy] = [point.x - centre.x, point.y - centre.y];
  const distance = Math.hypot(dx, dy);
  return distance <= radius ? point : { x: centre.x + dx * radius / distance, y: centre.y + dy * radius / distance };
}

/** Paper does not stretch and stays bound at the spine, so the corner cannot go everywhere the finger goes. */
export function reachable(point: Point, corner: Corner, { width, height }: LeafSize): Point {
  const near = { x: 0, y: corner === 'bottom' ? height : 0 };
  const far = { x: 0, y: corner === 'bottom' ? 0 : height };
  return within(within(point, near, width), far, Math.hypot(width, height));
}

/**
 * The fold when the corner of the leaf has been pulled to a place. It is the line in the middle between
 * the two, and what lies beyond it is seen from behind, mirrored on the fold. Null while the leaf lies flat.
 */
export function foldAt(wanted: Point, corner: Corner, size: LeafSize): Fold | null {
  const from = { x: size.width, y: corner === 'bottom' ? size.height : 0 };
  const to = reachable(wanted, corner, size);
  const [dx, dy] = [from.x - to.x, from.y - to.y];
  const distance = Math.hypot(dx, dy);
  if (distance < 0.5) return null;
  const angle = Math.atan2(dy, dx);
  const at = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
  // The spine is the origin of both sides of the leaf, so mirroring it on the fold gives the way of the back.
  const depth = -(at.x * Math.cos(angle) + at.y * Math.sin(angle));
  return { at, angle, back: { angle: 2 * angle, x: -2 * depth * Math.cos(angle), y: -2 * depth * Math.sin(angle) } };
}
