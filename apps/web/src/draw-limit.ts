import { OPS } from 'pdfjs-dist';

/** Files of real programs stay far below 100. The time a canvas needs grows with the square of the depth. */
export const maxDrawingDepth = 1000;

const opening = new Set<number>([OPS.save, OPS.paintFormXObjectBegin, OPS.beginGroup, OPS.beginAnnotation]);
const closing = new Set<number>([OPS.restore, OPS.paintFormXObjectEnd, OPS.endGroup, OPS.endAnnotation]);

/**
 * For `operationsFilter` of one drawing by PDF.js. Ends the drawing with an error when a file nests its states
 * without end. Nothing else can: with 20,000 of them a single step of the canvas keeps the page busy for seconds.
 */
export function depthLimit() {
  let depth = 0;
  return (index: number, { fnArray }: { fnArray: readonly number[] }) => {
    const step = fnArray[index] ?? 0;
    if (opening.has(step)) depth += 1;
    else if (closing.has(step)) depth = Math.max(0, depth - 1);
    if (depth > maxDrawingDepth) throw new Error('The states of this page are nested too deeply.');
    return true;
  };
}
