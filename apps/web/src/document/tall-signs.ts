import type { MeasureInk } from './glyph-names.ts';
import type { Drawn } from './match-glyphs.ts';
import type { Glyph } from './read-operators.ts';

/** Signs that formulas print larger than their text: sums, integrals, roots, bars, brackets and the pieces of tall ones. */
const mayBeTall = /^[∑∏∐∫∬∭∮⋂⋃⋀⋁⨀⨁⨂⨄⨅⨆√∣∥|‖()[\]{}⌊⌋⌈⌉⟨⟩\u239B-\u23B3\uF8E5-\uF8FE]$/u;
/** Ordinary type is no higher than this and reaches no further down, in units of its size. */
const [highestType, lowestType] = [1.12, -0.42];

type Extent = readonly [bottom: number, top: number];

/**
 * Where a tall sign stands. The mathematics fonts of TeX hang such signs from the line above, so a
 * box of the usual height would put a sum over the wrong line. Null for a sign of ordinary height.
 */
function extentOf(glyph: Glyph, measure: MeasureInk): Extent | null {
  const ink = measure(glyph.font, glyph.drawnAs);
  return ink && ink !== 'blank' && (ink.top - ink.bottom > highestType || ink.bottom < lowestType) ? [ink.bottom, ink.top] : null;
}

export type TallSign = { text: string; glyph: Glyph; extent: Extent };

/** The signs of a text that consists of nothing but tall ones. Some fonts keep them under the codes of letters, so `nameOf` tells what each is. */
export function findTallSigns(text: string, drawn: readonly Drawn[] | null, measure: MeasureInk, nameOf: (glyph: Glyph) => string | null): TallSign[] | null {
  const signOf = (index: number) => (drawn?.[index] && nameOf(drawn[index])) ?? text[index]!;
  if (!drawn || !text.trim() || !Array.from({ length: text.length }, (_, index) => signOf(index)).every((sign) => !sign.trim() || mayBeTall.test(sign))) return null;
  const signs: TallSign[] = [];
  for (const [index, glyph] of drawn.entries()) {
    if (!glyph || !text[index]?.trim()) continue;
    const extent = extentOf(glyph, measure);
    if (!extent) return null;
    signs.push({ text: signOf(index), glyph, extent });
  }
  return signs.length > 0 ? signs : null;
}
