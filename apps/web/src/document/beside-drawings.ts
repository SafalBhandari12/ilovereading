import { areaOf, centerInside, heightOf, overlap, widthOf } from './geometry.ts';
import type { Box } from './geometry.ts';
import { toSegments, verticallyAligned } from './layout.ts';
import type { Piece, Segment } from './layout.ts';
import { isWordLike } from './text.ts';

/** Words that recognition is this sure of were read, whatever is drawn near them. The text layer of a file does not say how sure it is. */
const sureConfidence = 80;
const isSure = ({ run, text }: Piece) => run.origin === 'ocr' && (run.confidence ?? 100) >= sureConfidence && text.trim().split(/\s+/).every(isWordLike);

/** The words of a line of text that lie within the drawing, when all of them were read. */
function wordsWithin({ pieces, size }: Segment, drawing: Box, bodySize: number) {
  if (size < bodySize * 0.87) return [];
  const inside = pieces.filter(({ box }) => centerInside(box, drawing));
  const outside = pieces.filter((piece) => !inside.includes(piece));
  return outside.filter(({ text }) => /\p{L}{2}/u.test(text)).length >= 2 && inside.every(isSure) ? inside : [];
}

/**
 * A drawing on a scan is found as a rectangle, and the text that runs around it reaches into its
 * corners. Gives the part of the rectangle that holds no word of such lines. The words outside of
 * it stay text. Null when no line reaches in, or when little would be left of the drawing.
 */
export function leaveText(drawing: Box, pieces: readonly Piece[], bodySize: number): Box | null {
  // A sign or an ornament in a line belongs to that line.
  if (heightOf(drawing) < bodySize * 4) return null;
  const near = pieces.filter(({ box, run }) => run.origin === 'ocr' && overlap(box[1], box[3], drawing[1], drawing[3]) > 0);
  const words = toSegments(near).flatMap((segment) => wordsWithin(segment, drawing, bodySize));
  if (words.length === 0) return null;
  const [left, top, right, bottom] = drawing;
  const margin = bodySize * 0.2;
  const onLeft = words.filter(({ box }) => box[0] + box[2] < left + right);
  const onRight = words.filter((word) => !onLeft.includes(word));
  const highest = Math.min(...words.map(({ box }) => box[1]));
  const lowest = Math.max(...words.map(({ box }) => box[3]));
  const rests: Box[] = [
    [Math.max(left, ...onLeft.map(({ box }) => box[2] + margin)), top, Math.min(right, ...onRight.map(({ box }) => box[0] - margin)), bottom],
    [left, lowest + margin, right, bottom],
    [left, top, right, highest - margin],
  ];
  const best = rests.filter((box) => widthOf(box) > 0 && box[3] > box[1]).sort((a, b) => areaOf(b) - areaOf(a))[0];
  return best && areaOf(best) > areaOf(drawing) * 0.4 ? best : null;
}

/** Words that were read badly and have the other words of their line right beside them. */
export function standsInLine(ink: Box, words: readonly Piece[], pieces: readonly Piece[], bodySize: number) {
  if (!words.some(({ text }) => /[\p{L}\p{N}]/u.test(text)) || heightOf(ink) > bodySize * 1.8 || widthOf(ink) > bodySize * 12) return false;
  return pieces.some(({ box, text }) => /\p{L}{2}/u.test(text) && words.some((word) => verticallyAligned(word.box, box)) &&
    !centerInside(box, ink) && Math.max(ink[0] - box[2], box[0] - ink[2]) < bodySize * 1.2);
}
