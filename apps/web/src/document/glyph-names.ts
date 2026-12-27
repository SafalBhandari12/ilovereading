import type { Glyph } from './read-operators.ts';

/** Where a font draws a character: distances from its start and its baseline, in units of the type size. */
export type Ink = { left: number; right: number; bottom: number; top: number };
/** 'blank' when the font draws nothing there, and null when the browser cannot say how it draws the character. */
export type MeasureInk = (font: string, character: string) => Ink | 'blank' | null;

/**
 * The two symbol fonts of the American Mathematical Society, by code. Files often leave out the names
 * of their characters, and a "less than or equal" then reads as a 6. A dash stands for a code without
 * a certain character, and a letter for itself.
 */
const symbolsA = (
  '⊡ ⊞ ⊠ □ ■ · ◊ ⧫ ↻ ↺ ⇌ ⇋ ⊟ ⊩ ⊪ ⊨ ↠ ↞ ⇇ ⇉ ⇈ ⇊ ↾ ⇂ ↿ ⇃ ↣ ↢ ⇆ ⇄ ↰ ↱ ' +
  '⇝ ↭ ↫ ↬ ≗ ≿ ≳ ⪆ ⊸ ∴ ∵ ≑ ≜ ≾ ≲ ⪅ ⪕ ⪖ ⋞ ⋟ ≼ ≦ ⩽ ≶ ‵ - ≓ ≒ ≽ ≧ ⩾ ≷ ' +
  '⊏ ⊐ ⊳ ⊲ ⊵ ⊴ ★ ≬ ▼ ▶ ◀ - - △ ▲ ▽ ≖ ⋚ ⋛ ⪋ ⪌ ¥ ⇛ ⇚ ✓ ⊻ ⊼ ⩞ ∠ ∡ ∢ ∝ ' +
  '⌣ ⌢ ⋐ ⋑ ⋓ ⋒ ⋏ ⋎ ⋋ ⋌ ⫅ ⫆ ≏ ≎ ⋘ ⋙ ⌜ ⌝ ® Ⓢ ⋔ ∔ ∽ ⋍ ⌞ ⌟ ✠ ∁ ⊺ ⊚ ⊛ ⊝'
).split(' ');
const symbolsB = (
  '- - ≰ ≱ ≮ ≯ ⊀ ⊁ ≨ ≩ - - ⪇ ⪈ ⋠ ⋡ ⋨ ⋩ ⋦ ⋧ - - ⪵ ⪶ ⪹ ⪺ ⪉ ⪊ ≁ ≇ ╱ ╲ ' +
  '- - - - ⫋ ⫌ - - ⊊ ⊋ ⊈ ⊉ ∦ ∤ ∤ ∦ ⊬ ⊮ ⊭ ⊯ ⋭ ⋬ ⋪ ⋫ ↚ ↛ ⇍ ⇏ ⇎ ↮ ⋇ ∅ ' +
  '∄ A B C D E F G H I J K L M N O P Q R S T U V W X Y Z - - - - - Ⅎ ⅁ - - - - ℧ ð ≂ - - - - - - - ' +
  '- - - - - - - - - - - - - - - -'
).split(' ');

/**
 * The symbol font of TeX, by code. Its slash without a width strikes out the sign after it, and read
 * as the figure 6 it would turn "is not equal" into "is equal".
 */
const symbolsOfTex = (
  '− · × ∗ ÷ ⋄ ± ∓ ⊕ ⊖ ⊗ ⊘ ⊙ ◯ ◦ • ≍ ≡ ⊆ ⊇ ≤ ≥ ⪯ ⪰ ∼ ≈ ⊂ ⊃ ≪ ≫ ≺ ≻ ' +
  '← → ↑ ↓ ↔ ↗ ↘ ≃ ⇐ ⇒ ⇑ ⇓ ⇔ ↖ ↙ ∝ ′ ∞ ∈ ∋ △ ▽ \u0338 - ∀ ∃ ¬ ∅ ℜ ℑ ⊤ ⊥ ' +
  'ℵ A B C D E F G H I J K L M N O P Q R S T U V W X Y Z ∪ ∩ ⊎ ∧ ∨ ' +
  '⊢ ⊣ ⌊ ⌋ ⌈ ⌉ { } ⟨ ⟩ | ‖ ↕ ⇕ \\ ≀ √ ⨿ ∇ ∫ ⊔ ⊓ ⊑ ⊒ § † ‡ ¶ ♣ ♦ ♥ ♠'
).split(' ');

/** The font of large signs of TeX, by code. A sum is an "X" there and a tall bracket a control code. */
const largeSignsOfTex = (
  '( ) [ ] ⌊ ⌋ ⌈ ⌉ { } ⟨ ⟩ | ‖ / \\ ( ) ( ) [ ] ⌊ ⌋ ⌈ ⌉ { } ⟨ ⟩ / \\ ' +
  '( ) [ ] ⌊ ⌋ ⌈ ⌉ { } ⟨ ⟩ / \\ / \\ ⎛ ⎞ ⎡ ⎤ ⎣ ⎦ ⎢ ⎥ ⎧ ⎫ ⎩ ⎭ ⎨ ⎬ ⎪ - ' +
  '⎝ ⎠ ⎜ ⎟ ⟨ ⟩ ⨆ ⨆ ∮ ∮ ⨀ ⨀ ⨁ ⨁ ⨂ ⨂ ∑ ∏ ∫ ⋃ ⋂ ⨄ ⋀ ⋁ ∑ ∏ ∫ ⋃ ⋂ ⨄ ⋀ ⋁ ' +
  '∐ ∐ - - - - - - [ ] ⌊ ⌋ ⌈ ⌉ { } √ √ √ √ √ - - - - - - - - - - -'
).split(' ');

/**
 * The Symbol font of PostScript and those made after it, by code from 0x20. Read as ordinary text,
 * its "identical to" is a "º", its "times" a "´" and its alpha an "a".
 */
const symbolsOfPostScript = (
  '- ! ∀ # ∃ % & ∋ ( ) ∗ + , − . / 0 1 2 3 4 5 6 7 8 9 : ; < = > ? ' +
  '≅ Α Β Χ Δ Ε Φ Γ Η Ι ϑ Κ Λ Μ Ν Ο Π Θ Ρ Σ Τ Υ ς Ω Ξ Ψ Ζ [ ∴ ] ⊥ _ ' +
  '- α β χ δ ε φ γ η ι ϕ κ λ μ ν ο π θ ρ σ τ υ ϖ ω ξ ψ ζ { | } ∼ - ' +
  '- - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - - ' +
  '€ ϒ ′ ≤ ⁄ ∞ ƒ ♣ ♦ ♥ ♠ ↔ ← ↑ → ↓ ° ± ″ ≥ × ∝ ∂ • ÷ ≠ ≡ ≈ … ⏐ ⎯ ↵ ' +
  'ℵ ℑ ℜ ℘ ⊗ ⊕ ∅ ∩ ∪ ⊃ ⊇ ⊄ ⊂ ⊆ ∈ ∉ ∠ ∇ ® © ™ ∏ √ ⋅ ¬ ∧ ∨ ⇔ ⇐ ⇑ ⇒ ⇓ ' +
  '◊ ⟨ ® © ™ ∑ ⎛ ⎜ ⎝ ⎡ ⎢ ⎣ ⎧ ⎨ ⎩ ⎪ - ⟩ ∫ ⌠ ⎮ ⌡ ⎞ ⎟ ⎠ ⎤ ⎥ ⎦ ⎫ ⎬ ⎭ -'
).split(' ');
/** Fonts of other makers that have the word in their name name their characters themselves. */
const isPostScriptSymbol = (name: string) => /^(?:Euclid|Standard)?[ -]?Symbol(?:MT|PS|Std|Neu)?(?=$|[-,])|^StandardSym/i.test(name);

/** Fonts of pictures and formulas that keep signs under the codes of letters. */
const isPictorial = (name: string) => /MathematicalPi|MathPi|MathExt|MT.?Extra|UniversalPi|PI_chars|Wingdings|Webdings/i.test(name);

/** Acrobat can redraw the letters of a scan with fonts it numbers itself, in shapes and sizes of their own. */
export const isScanFont = (name: string | undefined) => name !== undefined && /^(?:[A-Z]{6}\+)?Fd\d{3,}$/.test(name);

const tablesByFont: [RegExp, readonly string[]][] = [[/^(?:MSAM\d|[tp]xsya)/i, symbolsA], [/^(?:MSBM\d|[tp]xsyb)/i, symbolsB], [/^(?:CMEX\d|[tp]xex|LMMathExtension)/i, largeSignsOfTex]];

const near = (value: number, other: number, by: number) => Math.abs(value - other) < by;

const isUpright = ({ left, right, bottom, top }: Ink) => right - left < (top - bottom) * 0.92;

/**
 * Publishers keep a plus-minus or a times sign under the code of a figure, in fonts whose names say
 * nothing. Such a sign is as wide as it is tall. A figure is narrower, unless its type is stretched
 * and stands on the line at full height, or it is the round nought or two of the old style.
 */
function isFigure(ink: Ink, canBeRound: boolean) {
  return isUpright(ink) || (near(ink.bottom, 0, 0.025) && (ink.top > 0.64 || (canBeRound && ink.top < 0.56)));
}

/** What a character surely looks like. Anything else drawn under its name is something else. */
const expected: [RegExp, (ink: Ink) => boolean][] = [
  [/^=$/, ({ bottom, top }) => top - bottom < 0.55],
  [/^[-−–—~]$/, ({ bottom, top }) => top - bottom < 0.4],
  [/^[.,]$/, ({ top }) => top < 0.35],
  [/^[:;]$/, ({ left, right, top }) => top > 0.3 && right - left < 0.5],
  [/^\?$/, ({ top }) => top > 0.55],
  [/^\/$/, ({ bottom, top }) => top - bottom > 0.6],
  [/^`$/, ({ bottom }) => bottom > 0.25],
  // These letters stand on the line. A circle around the middle of the line under their name is a sign, such as that of the sun.
  [/^[acemnorsuvwx]$/, ({ left, right, bottom, top }) => bottom > -0.06 || top < 0.55 || !near(right - left, top - bottom, 0.06)],
  // Figures of the old style reach below the line, but never these.
  [/^[01268]$/, (ink) => ink.bottom > -0.12 && isFigure(ink, true)],
  [/^[34579]$/, (ink) => isFigure(ink, false)],
  [/^[ßþð]$/, (ink) => isUpright(ink)],
  // These letters stand on the line, and some reach below it. A sign that floats is as wide as it is tall.
  [/^[bdfhiklptyA-Z]$/, (ink) => isUpright(ink) || ink.bottom < 0.06 || ink.bottom > 0.3],
];

/** What the italic mathematics font of TeX draws under the codes of punctuation. */
const mathsItalic: Record<number, string> = { 0x2e: '▹', 0x2f: '◃', 0x3a: '.', 0x3b: ',', 0x3d: '/', 0x3f: '⋆', 0x60: 'ℓ' };

/** Some of the same font under a name that says nothing. Code and shape together are enough to tell. */
function readMathsLetter(code: number, { left, right, bottom, top }: Ink) {
  if (code === 0x3d && near(top, 0.75, 0.06) && near(bottom, -0.25, 0.06) && near(right - left, 0.39, 0.08)) return '/';
  if (code === 0x3b && near(top, 0.11, 0.06) && near(bottom, -0.19, 0.06) && right - left < 0.25) return ',';
  if (code === 0x60 && near(top, 0.7, 0.06) && near(bottom, -0.01, 0.04) && near(right - left, 0.38, 0.1)) return 'ℓ';
  if (code === 0x3a && near(top, 0.11, 0.06) && near(bottom, 0, 0.04) && right - left < 0.25) return '.';
  return null;
}

/**
 * Checks the names that a file gives its characters. A wrong name puts a clean but false character
 * into a sentence, so a name that contradicts the font or the drawing is replaced or marked.
 */
export class GlyphNames {
  readonly #nameOf: (font: string) => string | undefined;
  readonly #measure: MeasureInk;
  readonly #known = new Map<string, string | null>();

  constructor(nameOf: (font: string) => string | undefined, measure: MeasureInk) {
    this.#nameOf = nameOf;
    this.#measure = measure;
  }

  /** The text that the glyph stands for, or null when its name is wrong and nothing says what it is. */
  read(glyph: Glyph): string | null {
    const key = `${glyph.visible} ${glyph.font} ${glyph.code} ${glyph.drawnAs} ${glyph.text}`;
    let text = this.#known.get(key);
    if (text === undefined) {
      text = this.#check(glyph);
      this.#known.set(key, text);
    }
    return text;
  }

  #check({ font, code, drawnAs, text, visible }: Glyph) {
    if (!text.trim()) return text;
    const name = this.#nameOf(font) ?? '';
    // Publishers set some spaces in a font of signs, where the code of a space has no name.
    if (/^\p{Co}$/u.test(text) && visible && this.#measure(font, drawnAs) === 'blank') return ' ';
    if (isPostScriptSymbol(name)) {
      // A font that was cut down numbers its characters anew, but keeps their wrong names.
      const named = text.charCodeAt(0) & 0xff;
      const isRawName = text.charCodeAt(0) === named || text.charCodeAt(0) === 0xf000 + named;
      const known = symbolsOfPostScript[named - 0x20] ?? '-';
      if (isRawName && known !== '-' && (named === code || !symbolsOfPostScript.includes(text))) return known;
    }
    // A file that names its characters gets them right, and those are never plain letters or control codes.
    const isRaw = /^[\0-\x7f]$/.test(text);
    const table = tablesByFont.find(([pattern]) => pattern.test(name))?.[1];
    if (table && isRaw) {
      const known = table[code] ?? '-';
      return known === '-' ? null : known;
    }
    // Only where the name is no more than the code. This font also has characters with true names.
    if (/^(?:CMB?SY\d|LMMathSymbols)/i.test(name) && isRaw && text.charCodeAt(0) === code) {
      const known = symbolsOfTex[code] ?? '-';
      return known === '-' ? null : known;
    }
    if (isPictorial(name) && /^[!-~]$/.test(text)) return null;
    if (isScanFont(name)) return text;
    const isAsExpected = expected.find(([pattern]) => pattern.test(text))?.[1];
    // The words that recognition puts behind a scan are in fonts without shapes. What is not drawn contradicts nothing.
    if (!isAsExpected || !visible) return text;
    const ink = this.#measure(font, drawnAs);
    // An empty glyph says nothing about its name.
    if (!ink || ink === 'blank' || isAsExpected(ink)) return text;
    return (/^(?:CMMI|LMMathItalic)/.test(name) && mathsItalic[code]) || readMathsLetter(code, ink);
  }
}

const probeSize = 200;

/** Measures characters with the fonts that PDF.js loaded into this page. */
export function measureInBrowser(): MeasureInk {
  if (typeof document === 'undefined') return () => null;
  const loaded = new Set([...document.fonts].filter(({ status }) => status === 'loaded').map(({ family }) => family.replace(/^["']|["']$/g, '')));
  const context = document.createElement('canvas').getContext('2d');
  return (font, character) => {
    // Without the font, the browser would measure another one.
    if (!context || !loaded.has(font) || !character) return null;
    context.font = `${probeSize}px "${font}"`;
    const { actualBoundingBoxLeft, actualBoundingBoxRight, actualBoundingBoxAscent, actualBoundingBoxDescent } = context.measureText(character);
    const ink = {
      left: -actualBoundingBoxLeft / probeSize, right: actualBoundingBoxRight / probeSize,
      bottom: -actualBoundingBoxDescent / probeSize, top: actualBoundingBoxAscent / probeSize,
    };
    if (Object.values(ink).some((edge) => !Number.isFinite(edge))) return null;
    return ink.right - ink.left > 0.01 && ink.top - ink.bottom > 0.01 ? ink : 'blank';
  };
}
