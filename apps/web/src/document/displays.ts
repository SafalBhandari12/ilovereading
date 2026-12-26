import { centerInside, heightOf, middleOf, overlap, unionAll, widthOf } from './geometry.ts';
import type { Box } from './geometry.ts';
import { piecesOf, segmentText } from './layout.ts';
import type { Piece, Region, Segment } from './layout.ts';
import { enumerator, isFormulaNumber } from './text.ts';
import { isWordless, isWordlessFormula, mathFont } from './regions.ts';

/** A formula always has one of these, while a table of figures with their errors has none. */
const formulaSign = /[=<>≤≥⩽⩾≈≠≡≃≅∼∝→↦≪≫≲≳⊂⊆∈∑∏∫∮⋃⋂√]/;
/** The few words that stand inside of formulas. */
const glue = /^(?:if|for|and|or|on|in|as|when|where|with|otherwise|else|such that|subject to|for all|for every|for each|for some|a\.?[es]\.?)$/i;

type Member = { box: Box; segment?: Segment; region?: Region };

const boxOf = ({ box, inline = [] }: Segment) => unionAll([box, ...inline.map((region) => region.box)]);
/** Recognized signs are too often wrong, and program code has signs of its own. */
const isPrinted = ({ pieces }: Segment) => pieces.every(({ run }) => run.origin === 'digital' && run.monospaced !== true);
const isMathPiece = ({ run, text }: Piece) => mathFont.test(run.fontName ?? '') || formulaSign.test(text);

/** Within a sentence, sums and brackets are printed small enough for its line. */
const isDisplayed = ({ pieces, size }: Segment) => pieces.some(({ box }) => heightOf(box) > size * 1.4);
const longWords = (text: string) => text.match(/\p{L}{4,}/gu)?.length ?? 0;

/** Letters of a mathematics font or signs, and no words. A bound can have one, as in "x good". */
function isMaths(segment: Segment) {
  const text = segmentText(segment);
  const isFormula = isWordlessFormula(text) || (isDisplayed(segment) && longWords(text) <= 2 && segment.pieces.filter(isMathPiece).length >= segment.pieces.length * 0.3);
  return isPrinted(segment) && isFormula && !enumerator.test(text) && (segment.pieces.some(isMathPiece) || segment.inline?.some(({ inline }) => inline === 'fraction') === true);
}

/** A formula within a sentence can fill the first or the last line of a paragraph, right below the line before. */
function isLineOfText(segment: Segment, prose: readonly Segment[]) {
  return prose.some(({ box, size }) => {
    const step = Math.abs(middleOf(segment.box) - middleOf(box));
    return Math.abs(box[0] - segment.box[0]) < size * 0.5 && step > size * 0.5 && step < size * 1.5;
  });
}

/** The next step of a calculation, on a line of its own. */
const opensStep = ({ segment }: Member) => segment !== undefined && /^[=<>≤≥⩽⩾≈≠≡≃≅∼≪≫≲≳+−]/.test(segmentText(segment));

function isNear(first: Member, second: Member, size: number) {
  const [a, b] = [first.box, second.box];
  const lower = middleOf(a) > middleOf(b) ? first : second;
  const [across, down] = [overlap(a[0], a[2], b[0], b[2]), overlap(a[1], a[3], b[1], b[3])];
  // Side by side, both bases or brackets are level. One above the other, bounds and steps nearly touch.
  return down > Math.min(heightOf(a), heightOf(b)) * 0.3 ? across > -size * 2.2 : across > -size * 0.3 && down > -size * (opensStep(lower) ? 1.1 : 0.6);
}

function grow(seed: Member, rest: Set<Member>, size: number) {
  const members = [seed];
  for (const member of members) {
    for (const other of rest) {
      if (!isNear(member, other, size)) continue;
      rest.delete(other);
      members.push(other);
    }
  }
  return members;
}

/** The number of a formula stands level with it, and nothing else between the two. */
function isNumberOf(number: Segment, formula: Box, all: readonly Segment[], own: ReadonlySet<Segment>) {
  if (middleOf(number.box) < formula[1] || middleOf(number.box) > formula[3]) return false;
  // On the left only where nothing stands left of it, because it would otherwise belong to that.
  const isLeft = number.box[2] < formula[0];
  if (isLeft && all.some((other) => other !== number && other.box[2] < number.box[0] && overlap(other.box[1], other.box[3], number.box[1], number.box[3]) > 0)) return false;
  const [from, to] = !isLeft ? [formula[2], number.box[0]] : [number.box[2], formula[0]];
  return !all.some((other) => other !== number && !own.has(other) && overlap(other.box[0], other.box[2], from, to) > 0 && overlap(other.box[1], other.box[3], formula[1], formula[3]) > 0);
}

/** The parts of tall brackets, by their proper names and by the codes that Adobe gave them. */
const bracketPart = /^[\u239B-\u23AD\uF8E6-\uF8FE]$/u;

const bracketsOf = (pieces: readonly Piece[]) => pieces.filter(({ text }) => bracketPart.test(text.trim())).map(({ box }) => box);

/** A line of words can hold the upper or lower end of a tall bracket whose other parts are in the formula. */
function continuesBracket(segment: Segment, brackets: readonly Box[], bodySize: number) {
  return bracketsOf(piecesOf(segment)).some((own) => brackets.some((other) => Math.abs(own[0] - other[0]) < bodySize * 0.2 && overlap(own[1], own[3], other[1], other[3]) > -bodySize * 0.4));
}

/** The space from the first to the last of the tall brackets of a formula. Whatever stands in it belongs to the formula, also words. */
function spaceInBrackets(members: readonly Member[], bodySize: number): Box | null {
  const parts = members.flatMap(({ segment, region }) => bracketsOf(segment ? piecesOf(segment) : region!.pieces));
  if (parts.length < 4) return null;
  const space = unionAll(parts);
  const isAt = (side: 0 | 2) => heightOf(unionAll(parts.filter((box) => Math.abs(box[side] - space[side]) < bodySize * 0.2))) > bodySize * 1.8;
  return widthOf(space) > bodySize * 3 && isAt(0) && isAt(2) ? space : null;
}

/**
 * Finds formulas on lines of their own whose parts stand above and beside each other: bounds, tall
 * brackets, cases and the steps of a calculation. Each becomes one picture before anything decides
 * on the order of its parts. Takes them out of the segments and the regions.
 */
export function gatherDisplays(segments: Set<Segment>, regions: Region[], bodySize: number): Region[] {
  const all = [...segments];
  const prose = all.filter((segment) => (segmentText(segment).match(/\p{L}{2,}/gu)?.length ?? 0) >= 3 && !isMaths(segment));
  const candidates = new Set<Member>([
    ...all.filter((segment) => isMaths(segment) && !isLineOfText(segment, prose)).map((segment) => ({ segment, box: boxOf(segment) })),
    ...regions.filter(({ kind }) => kind === 'equation').map((region) => ({ region, box: region.box })),
  ]);
  const found: Region[] = [];
  for (const seed of candidates) {
    candidates.delete(seed);
    const members = grow(seed, candidates, bodySize);
    const own = new Set(members.flatMap(({ segment }) => segment ?? []));
    let box = unionAll(members.map((member) => member.box));
    for (let count = -1; count !== members.length;) {
      count = members.length;
      const brackets = members.flatMap(({ segment, region }) => bracketsOf(segment ? piecesOf(segment) : region!.pieces));
      for (const segment of brackets.length > 0 ? segments : []) {
        if (own.has(segment) || !continuesBracket(segment, brackets, bodySize)) continue;
        own.add(segment);
        members.push({ segment, box: segment.box });
      }
    }
    box = unionAll(members.map((member) => member.box));
    const enclosed = spaceInBrackets(members, bodySize);
    // Words between the parts, plain figures of a bound, and the number at the margin.
    for (const segment of segments) {
      if (own.has(segment)) continue;
      const text = segmentText(segment);
      const isWithin = overlap(segment.box[1], segment.box[3], box[1], box[3]) > heightOf(segment.box) * 0.5 &&
        overlap(segment.box[0], segment.box[2], box[0], box[2]) > -bodySize * 2.2;
      const isInside = isWithin && segment.box[0] > box[0] && segment.box[2] < box[2] && longWords(text) <= 1 && text.length <= 24;
      if (isInside || (enclosed && centerInside(segment.box, enclosed)) || (isWithin && (glue.test(text) || (text.length <= 12 && isWordless(text)))) || (isFormulaNumber(text) && isNumberOf(segment, box, all, own))) {
        own.add(segment);
        members.push({ segment, box: segment.box });
      }
    }
    box = unionAll(members.map((member) => member.box));
    const text = members.map(({ segment, region }) => segment ? segmentText(segment) : region!.label ?? '=').join(' ');
    const collides = all.some((segment) => !own.has(segment) && overlap(segment.box[0], segment.box[2], box[0], box[2]) > 0 &&
      overlap(segment.box[1], segment.box[3], box[1], box[3]) > heightOf(segment.box) * 0.4);
    if ((members.length < 2 && !(seed.segment && isDisplayed(seed.segment))) || !formulaSign.test(text) || collides || widthOf(box) < bodySize) continue;
    for (const { segment, region } of members) {
      if (segment) segments.delete(segment);
      if (region) regions.splice(regions.indexOf(region), 1);
    }
    found.push({ kind: 'equation', box, pieces: members.flatMap(({ segment, region }) => segment ? piecesOf(segment) : region!.pieces) });
  }
  return found;
}
