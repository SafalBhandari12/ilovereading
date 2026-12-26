import { heightOf, median, middleOf, overlap, unionAll, widthOf } from './geometry.ts';
import type { Box } from './geometry.ts';
import { findCaption, isCaption } from './figures.ts';
import { piecesOf, segmentText, toRows } from './layout.ts';
import type { Region, Row, Segment } from './layout.ts';
import { endsSentence } from './text.ts';

const wordsIn = (text: string) => text.match(/\p{L}{2,}/gu)?.length ?? 0;
const isFigureCell = (text: string) => text.length <= 14 && /\d/.test(text) && wordsIn(text) === 0;
const isAligned = (a: Box, b: Box, by: number) => Math.abs(a[0] - b[0]) < by || Math.abs(a[2] - b[2]) < by || Math.abs(a[0] + a[2] - b[0] - b[2]) < by;

function take(region: Region, own: readonly Segment[], segments: Set<Segment>) {
  for (const segment of own) segments.delete(segment);
  region.pieces.push(...own.flatMap(piecesOf));
  region.box = unionAll([region.box, ...own.map(({ box }) => box)]);
}

/** Two cells at least, or one that stands over a column other than the first, where no text would begin. */
function isRowOfTable(row: Row, { box: table, pieces }: Region, bodySize: number, isSecond: boolean) {
  const { segments, text } = row;
  if (isCaption(row, bodySize)) return false;
  // Cells with sentences in them begin where the cells of the other rows do.
  const inColumn = segments.filter(({ box }) => pieces.some((piece) => Math.abs(piece.box[0] - box[0]) < bodySize * 0.3));
  if (segments.length >= 2 && inColumn.length >= 2 && inColumn.length >= segments.length * 0.6) return true;
  // The upper line of a heading whose lower one was found.
  if (isSecond && text.length <= 60 && !endsSentence(text) && table[1] - row.box[3] < bodySize * 0.4) return true;
  if (text.length > 90) return false;
  if (segments.some((segment) => wordsIn(segmentText(segment)) > 6 || widthOf(segment.box) > widthOf(table) * 0.5)) return false;
  return segments.length >= 2 || segments[0]!.box[0] > table[0] + widthOf(table) * 0.2;
}

/**
 * The lines of a table can begin below its heading or end above its last rows. Cells left outside
 * would join the text around them, so they become part of the picture.
 */
function completeTable(region: Region, segments: Set<Segment>, bodySize: number) {
  for (const side of [-1, 1]) {
    for (let count = 0; ; count += 1) {
      const { box } = region;
      const near = [...segments].filter((segment) => segment.box[0] > box[0] - bodySize && segment.box[2] < box[2] + bodySize &&
        (side < 0 ? segment.box[3] < box[1] + bodySize * 0.3 && box[1] - segment.box[3] < bodySize * 1.1
          : segment.box[1] > box[3] - bodySize * 0.3 && segment.box[1] - box[3] < bodySize * 0.8));
      const rows = toRows(near);
      const row = side < 0 ? rows.at(-1) : rows[0];
      if (!row || !isRowOfTable(row, region, bodySize, side < 0 && count > 0)) break;
      take(region, row.segments, segments);
    }
  }
}

/** Figures one below the other, at the same edge and in even steps. */
function findStacks(cells: readonly Segment[]) {
  const stacks: Segment[][] = [];
  for (const cell of [...cells].sort((a, b) => a.box[1] - b.box[1])) {
    const stack = stacks.find((own) => {
      const last = own.at(-1)!;
      const step = middleOf(cell.box) - middleOf(last.box);
      return isAligned(last.box, cell.box, cell.size * 0.4) && step > cell.size * 0.7 && step < cell.size * 2.6;
    });
    if (stack) stack.push(cell);
    else stacks.push([cell]);
  }
  return stacks.filter(({ length }) => length >= 4);
}

const levelWith = (a: Segment, b: Segment) => overlap(a.box[1], a.box[3], b.box[1], b.box[3]) > Math.min(heightOf(a.box), heightOf(b.box)) * 0.5;

/**
 * Small tables without lines in the margin beside the text. Their rows would otherwise run into
 * the lines they stand level with.
 */
function findTablesBesideText(segments: Set<Segment>, bodySize: number): Region[] {
  const all = [...segments];
  const stacks = findStacks(all.filter((segment) => isFigureCell(segmentText(segment))));
  const found: Region[] = [];
  const used = new Set<Segment[]>();
  for (const first of stacks) {
    if (used.has(first)) continue;
    const group = [first];
    for (const other of stacks) {
      if (used.has(other) || group.includes(other)) continue;
      const box = unionAll(group.flat().map((cell) => cell.box));
      const own = unionAll(other.map((cell) => cell.box));
      const level = other.filter((cell) => first.some((known) => levelWith(known, cell))).length;
      if (level >= other.length * 0.7 && Math.max(own[0] - box[2], box[0] - own[2]) < bodySize * 6) group.push(other);
    }
    if (group.length < 2) continue;
    const cells = group.flat();
    const box = unionAll(cells.map((cell) => cell.box));
    const beside = all.filter((segment) => !cells.includes(segment) && wordsIn(segmentText(segment)) >= 3 && middleOf(segment.box) > box[1] && middleOf(segment.box) < box[3] &&
      (segment.box[0] > box[2] || segment.box[2] < box[0]));
    if (beside.length < 2) continue;
    for (const stack of group) used.add(stack);
    const region: Region = { kind: 'table', box, pieces: [] };
    take(region, cells, segments);
    // The names of the rows and the head of each column.
    const pitch = median(first.slice(1).map((cell, index) => middleOf(cell.box) - middleOf(first[index]!.box)));
    const heads = [...segments].filter((segment) => segmentText(segment).length <= 24 && group.some((stack) => isAligned(stack[0]!.box, segment.box, bodySize)) &&
      region.box[1] - middleOf(segment.box) > 0 && region.box[1] - middleOf(segment.box) < pitch * 1.3);
    take(region, heads, segments);
    found.push(region);
  }
  return found;
}

/** Makes every table one picture with all of its cells, before anything decides on the order of the page. */
export function gatherTables(segments: Set<Segment>, regions: readonly Region[], bodySize: number): Region[] {
  for (const region of regions) {
    if (region.kind !== 'table') continue;
    const captions = findCaption(region, [...segments], bodySize);
    for (const caption of captions) segments.delete(caption);
    completeTable(region, segments, bodySize);
    for (const caption of captions) segments.add(caption);
  }
  return findTablesBesideText(segments, bodySize);
}
