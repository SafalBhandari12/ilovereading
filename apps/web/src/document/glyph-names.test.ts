import { describe, expect, test } from 'vitest';
import { GlyphNames } from './glyph-names.ts';
import type { Ink } from './glyph-names.ts';
import type { Glyph } from './read-operators.ts';

const glyph = (text: string, code: number): Glyph =>
  ({ text, code, from: [0, 0], to: [5, 0], size: 10, visible: true, clipped: false, font: 'f1', drawnAs: text, order: 0 });
const read = (fontName: string, text: string, code: number, ink: Ink | null = null) =>
  new GlyphNames(() => fontName, () => ink).read(glyph(text, code));

const slash: Ink = { left: 0.05, right: 0.44, bottom: -0.25, top: 0.75 };
const six: Ink = { left: 0.04, right: 0.46, bottom: -0.02, top: 0.68 };

describe('names of characters', () => {
  test('the symbol fonts of the AMS are read by their codes', () => {
    expect(read('MSAM10', '6', 0x36)).toBe('⩽');
    expect(read('MSAM10', '>', 0x3e)).toBe('⩾');
    expect(read('MSBM10', 'R', 0x52)).toBe('R');
    expect(read('MSBM10', '(', 0x28)).toBe('⊊');
  });

  test('the symbol font of TeX is read by its codes where the file gives no names', () => {
    expect(read('CMSY10', '6', 0x36)).toBe('\u0338');
    expect(read('CMSY10', 'p', 0x70)).toBe('√');
    expect(read('CMSY10', '\x7f', 0x7f)).toBe('♠');
    expect(read('CMSY8', 'A', 0x41)).toBe('A');
    expect(read('CMSY10', '{', 0x66)).toBe('{');
    expect(read('CMSY10', '7', 0x37)).toBeNull();
  });

  test('the font of large signs is read by its codes, where a sum is an X', () => {
    expect(read('txex', 'X', 0x58)).toBe('∑');
    expect(read('CMEX10', '\0', 0)).toBe('(');
    expect(read('CMEX10', '∑', 0x58)).toBe('∑');
  });

  test('a recognized word that is not drawn cannot contradict its name', () => {
    const names = new GlyphNames(() => 'GlyphLessFont', () => six);
    expect(names.read(glyph(',', 0x2c))).toBeNull();
    expect(names.read({ ...glyph(',', 0x2c), visible: false })).toBe(',');
  });

  test('a name that the file gives itself stays', () => {
    expect(read('MSAM10', '⩽', 0x36)).toBe('⩽');
    expect(read('CMR10', '6', 0x36)).toBe('6');
  });

  test('letters of a font of signs are not believed', () => {
    expect(read('MathematicalPi-One', 'p', 0x70)).toBeNull();
    expect(read('MSAM10', '\x1f', 0x5e)).not.toBe('\x1f');
  });

  test('a name that the drawing contradicts is replaced where the font is known', () => {
    expect(read('CMMI10', '=', 0x3d, slash)).toBe('/');
    expect(read('Unnamed', '=', 0x3d, slash)).toBe('/');
    expect(read('CMMI10', '=', 0x3d, { left: 0.05, right: 0.7, bottom: 0.13, top: 0.37 })).toBe('=');
  });

  test('the script l of formulas is no accent', () => {
    const scriptL: Ink = { left: 0.02, right: 0.39, bottom: -0.02, top: 0.7 };
    expect(read('Unnamed', '`', 0x60, scriptL)).toBe('ℓ');
    expect(read('CMMI10', '`', 0x60, scriptL)).toBe('ℓ');
    expect(read('Unnamed', '`', 0x12, scriptL)).toBeNull();
    expect(read('Unnamed', '`', 0x60, { left: 0.05, right: 0.24, bottom: 0.51, top: 0.68 })).toBe('`');
  });

  test('and marked as unsure everywhere else', () => {
    expect(read('Unnamed', '.', 0x99, six)).toBeNull();
    expect(read('Unnamed', '6', 0x36, six)).toBe('6');
    expect(read('Unnamed', '=', 0x99, null)).toBe('=');
  });

  test('a letter that is drawn as a sign around the line is unsure', () => {
    expect(read('Unnamed', 'e', 0x65, { left: 0.05, right: 0.73, bottom: -0.08, top: 0.59 })).toBeNull();
    expect(read('Unnamed', ';', 0x3b, { left: 0.05, right: 0.73, bottom: 0.08, top: 0.51 })).toBeNull();
    expect(read('Unnamed', 'e', 0x65, { left: 0.03, right: 0.42, bottom: -0.01, top: 0.46 })).toBe('e');
    expect(read('Capitals', 'e', 0x65, { left: 0.03, right: 0.6, bottom: -0.01, top: 0.7 })).toBe('e');
  });

  test('a figure that is drawn as wide as it is tall is a sign', () => {
    const plusMinus: Ink = { left: 0.12, right: 0.71, bottom: 0.03, top: 0.62 };
    for (const figure of '0123456789') expect(read('Unnamed', figure, figure.charCodeAt(0), plusMinus)).toBeNull();
    expect(read('Unnamed', '5', 0x35, { left: 0.05, right: 0.6, bottom: 0.13, top: 0.37 })).toBeNull();
    expect(read('Unnamed', '0', 0x30, { left: 0.04, right: 0.49, bottom: -0.01, top: 0.44 })).toBe('0');
    expect(read('Unnamed', '7', 0x37, { left: 0.04, right: 0.44, bottom: -0.22, top: 0.44 })).toBe('7');
    expect(read('Stretched', '6', 0x36, { left: 0.05, right: 0.8, bottom: -0.01, top: 0.7 })).toBe('6');
  });

  test('a letter that is drawn as a sign is unsure too', () => {
    const copyright: Ink = { left: 0.08, right: 0.76, bottom: -0.01, top: 0.67 };
    expect(read('Unnamed', 'ß', 0x02, copyright)).toBeNull();
    expect(read('Unnamed', 'ß', 0xdf, { left: 0.03, right: 0.49, bottom: -0.01, top: 0.68 })).toBe('ß');
    expect(read('Unnamed', 'B', 0x42, { left: 0.05, right: 0.65, bottom: 0.08, top: 0.55 })).toBeNull();
    expect(read('Unnamed', 'T', 0x54, { left: 0.02, right: 0.4, bottom: 0.4, top: 0.68 })).toBe('T');
  });

  test('a private code that draws nothing is a space', () => {
    const nothing = new GlyphNames(() => 'Unnamed', () => 'blank');
    expect(nothing.read(glyph('\uE020', 0x20))).toBe(' ');
    expect(nothing.read({ ...glyph('\uE020', 0x20), visible: false })).toBe('\uE020');
    expect(read('Unnamed', '\uE020', 0x20, six)).toBe('\uE020');
  });

  test('the Symbol font of PostScript is read by its codes', () => {
    expect(read('EuclidSymbol', 'º', 0xba)).toBe('≡');
    expect(read('Symbol', '´', 0xb4)).toBe('×');
    expect(read('SymbolMT', '\uF061', 0x61)).toBe('α');
    expect(read('Symbol', 'W', 0x38)).toBe('Ω');
    expect(read('Symbol', '×', 0x71)).toBe('×');
    expect(read('Symbol', '=', 0x1e)).toBe('=');
    expect(read('Symbol', '≤', 0xa3)).toBe('≤');
    expect(read('SymbolicSans', 'a', 0x61)).toBe('a');
  });

  test('the fonts that Acrobat makes for a scan have shapes of their own', () => {
    expect(read('Fd123456', '.', 0x2e, six)).toBe('.');
  });
});
