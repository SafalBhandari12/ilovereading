import { describe, expect, it } from 'vitest';
import { contrast, customColours, isColour, isDarkPaper, readableContrast } from './paper-colours';
import { bookGeometry, defaultSettings } from './settings';
import { repairChange, repairForBook } from './settings-store';

describe('stored settings', () => {
  it('keep every value that is known and drop only the others', () => {
    expect(repairChange({
      size: 22, family: 'mono', leading: 9, tone: 'neon', customPaper: 'red', customInk: '#101010', turnSound: 'yes', texture: false, extra: 1,
    })).toEqual({ size: 22, family: 'mono', customInk: '#101010', texture: false });
  });

  it('accept everything that can be chosen', () => {
    expect(repairChange(defaultSettings)).toEqual(defaultSettings);
  });

  it.each([undefined, null, 7, 'dark', []])('start empty from %j', (value) => {
    expect(repairChange(value)).toEqual({});
    expect(repairForBook(value)).toEqual({ version: 1, settings: null });
  });

  it('tell a book without settings from one whose settings are all standard', () => {
    expect(repairForBook({ settings: {} }).settings).toEqual({});
    expect(repairForBook({ settings: null }).settings).toBeNull();
  });

  it('drop a damaged view of the original pages as a whole', () => {
    const original = { layout: 'single', zoom: 1.5, turns: 1 };
    expect(repairForBook({ original }).original).toEqual(original);
    for (const broken of [{ zoom: 400 }, { turns: 5 }, { layout: 'pile' }, { zoom: '2' }]) {
      expect(repairForBook({ original: { ...original, ...broken } })).not.toHaveProperty('original');
    }
  });
});

describe('colours of the reader', () => {
  it('measures contrast as WCAG does', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrast('#767676', '#ffffff')).toBeGreaterThanOrEqual(readableContrast);
    expect(contrast('#777777', '#ffffff')).toBeLessThan(readableContrast);
  });

  it('starts with colours that can be read', () => {
    expect(contrast(defaultSettings.customInk, defaultSettings.customPaper)).toBeGreaterThan(readableContrast);
  });

  it.each(['#ffffff', '#e4ecdf', '#101418', '#4a3a2a', '#c8b48a'])('finds small print and focus colours that show on %s', (paper) => {
    const ink = isDarkPaper(paper) ? '#f4f4f4' : '#101010';
    const colours = customColours(paper, ink);
    expect(Object.values(colours).every(isColour)).toBe(true);
    expect(contrast(colours['--ink-soft']!, paper)).toBeGreaterThanOrEqual(readableContrast);
    expect(contrast(colours['--focus']!, paper)).toBeGreaterThanOrEqual(3);
  });
});

describe('room for a scene', () => {
  it.each([[1440, 780], [768, 860], [390, 640]])('is left around the book at %i by %i', (width, height) => {
    const plain = bookGeometry(width, height, defaultSettings);
    const scenic = bookGeometry(width, height, defaultSettings, true);
    expect(scenic.pageHeight).toBeLessThan(plain.pageHeight);
    expect(width - scenic.pageWidth * scenic.pagesPerSpread).toBeGreaterThanOrEqual(width * 0.12 - 2);
    expect(scenic.contentHeight % scenic.line).toBe(0);
  });
});
