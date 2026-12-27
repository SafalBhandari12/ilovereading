import { describe, expect, it } from 'vitest';
import type { ReflowDocument, SourceSpan, TextBlock } from '../document/model';
import { createLocator, quoteText, resolveLocator } from '../reflow/locator';
import type { Correction } from '../storage/library-records';
import { applyCorrections, passageInstead, passageLocator } from './apply-corrections';
import { cleanWording } from './correct-block';
import { diffLetters, diffWords, joinChanges } from './text-diff';

/** One block for each text. Each line of 40 characters or less is a span of its own. */
function book(texts: readonly (string | Partial<TextBlock> & { text: string })[], ids = texts.map((_, index) => `b${index}`)): ReflowDocument {
  return {
    formatVersion: 1, revisionId: 'r', coverage: [],
    blocks: texts.map((entry, index) => {
      const { text, ...more } = typeof entry === 'string' ? { text: entry } : entry;
      const sources: SourceSpan[] = [];
      for (let start = 0; start < text.length; start += 40) {
        const top = 0.05 + index * 0.2 + (start / 40) * 0.03;
        const end = Math.min(text.length, start + 40);
        sources.push({ pageIndex: 0, bbox: [0.1, top, 0.1 + (end - start) * 0.02, top + 0.02], start, end });
      }
      return { id: ids[index]!, type: 'paragraph', text, sources, origin: 'digital', confidence: null, ...more } as TextBlock;
    }),
  };
}

let clock = 0;
function correct(document: ReflowDocument, blockId: string, text: string): Correction {
  clock += 1;
  return { id: `c${clock}`, bookId: 'book', locator: passageLocator(document, blockId)!, text, history: [], createdAt: clock, updatedAt: clock };
}

const blockOf = (document: ReflowDocument, id: string) => document.blocks.find((block) => block.id === id) as TextBlock;
const highlight = (document: ReflowDocument, blockId: string, words: string) => {
  const start = blockOf(document, blockId).text.indexOf(words);
  return createLocator(document, [{ blockId, start, end: start + words.length }])!;
};
const found = (document: ReflowDocument, locator: ReturnType<typeof highlight>) => {
  const resolution = resolveLocator(document, locator);
  return resolution.status === 'unresolved' ? null : quoteText(document, resolution.ranges);
};

const extracted = book([
  'Tlie quick brown fox jumps over the lazy dog, and tlie dog sleeps on in the warm sun.',
  'Another paragraph that nobody has to correct.',
]);

describe('differences', () => {
  it('cover both texts', () => {
    const [before, after] = ['one two three four', 'one 2 three, four five'];
    const pieces = diffWords(before, after);
    expect(pieces.map(({ from, to }) => before.slice(from, to)).join('')).toBe(before);
    expect(pieces.map(({ newFrom, newTo }) => after.slice(newFrom, newTo)).join('')).toBe(after);
    expect(pieces.filter(({ isSame }) => !isSame).map(({ from, to, newFrom, newTo }) => [before.slice(from, to), after.slice(newFrom, newTo)]))
      .toEqual([['two', '2'], ['', ','], ['', ' five']]);
  });

  it('show words that changed in a row as one change', () => {
    expect(joinChanges(diffWords('one two three', '1 2 three'), 'one two three').map(({ isSame }) => isSame)).toEqual([false, true]);
  });

  it('do not cut a letter from its accent or an emoji in two', () => {
    for (const [before, after] of [['cafe', 'cafe\u0301'], ['a\u{1F600}', 'a\u{1F601}']] as const) {
      const changed = diffLetters(before, after).filter(({ isSame }) => !isSame);
      expect(after.slice(changed[0]!.newFrom)).toMatch(/^(e\u0301|\u{1F601})/u);
    }
  });
});

describe('applying corrections', () => {
  it('returns the same document when there is nothing to do', () => {
    expect(applyCorrections(extracted, []).document).toBe(extracted);
  });

  it('changes the words and keeps the block, its place and the extracted document', () => {
    const before = structuredClone(extracted);
    const fixed = 'The quick brown fox jumps over the lazy dog, and the dog sleeps on in the warm sun.';
    const { document, unplaced, placed } = applyCorrections(extracted, [correct(extracted, 'b0', fixed)]);
    const block = blockOf(document, 'b0');
    expect(block.text).toBe(fixed);
    expect(unplaced).toEqual([]);
    expect([...placed.keys()]).toEqual(['b0']);
    expect(extracted).toEqual(before);
    expect(document.blocks[1]).toBe(extracted.blocks[1]);
    // The spans still cover the text in order.
    expect(block.sources[0]!.start).toBe(0);
    expect(block.sources.at(-1)!.end).toBe(fixed.length);
    for (const [index, span] of block.sources.entries()) if (index > 0) expect(span.start).toBe(block.sources[index - 1]!.end);
  });

  it('keeps highlights whose words are still there, exactly where they were', () => {
    const locators = ['quick brown', 'lazy dog', 'warm sun'].map((words) => highlight(extracted, 'b0', words));
    const longer = 'Once upon a time the quick brown fox jumps over the lazy dog, and the dog sleeps on in the warm sun.';
    const { document } = applyCorrections(extracted, [correct(extracted, 'b0', longer)]);
    expect(locators.map((locator) => found(document, locator))).toEqual(['quick brown', 'lazy dog', 'warm sun']);
  });

  it('leaves a highlight without a place when its words were rewritten', () => {
    const locator = highlight(extracted, 'b0', 'Tlie quick');
    const { document } = applyCorrections(extracted, [correct(extracted, 'b0', 'The quick brown fox jumps over the lazy dog, and tlie dog sleeps on in the warm sun.')]);
    expect(found(document, locator)).toBeNull();
    expect(found(extracted, locator)).toBe('Tlie quick');
  });

  it('never gives a highlight to the same words at another place', () => {
    const locator = highlight(extracted, 'b0', 'tlie dog');
    const { document } = applyCorrections(extracted, [correct(extracted, 'b0', 'tlie dog tlie quick brown fox jumps over the lazy cat, and a cat sleeps on in the warm sun.')]);
    expect(found(document, locator)).toBeNull();
  });

  it('keeps a highlight that was made on the corrected words, until they are restored', () => {
    const { document } = applyCorrections(extracted, [correct(extracted, 'b0', extractedText().replace('Tlie', 'The'))]);
    const locator = highlight(document, 'b0', 'The quick');
    expect(found(document, locator)).toBe('The quick');
    expect(found(extracted, locator)).toBeNull();
  });

  it('finds the passage in a new version of the text with other ids', () => {
    const correction = correct(extracted, 'b0', 'Better words.');
    const renamed = book([extractedText(), 'Another paragraph that nobody has to correct.'], ['x9', 'x10']);
    expect(blockOf(applyCorrections(renamed, [correction]).document, 'x9').text).toBe('Better words.');
  });

  it('reports a correction when the new version reads other words there, and suggests the passage', () => {
    const correction = correct(extracted, 'b0', 'Better words.');
    const improved = book([extractedText().replace('Tlie', 'The'), 'Another paragraph that nobody has to correct.']);
    const { document, unplaced } = applyCorrections(improved, [correction]);
    expect(document).toBe(improved);
    expect(unplaced).toEqual([correction]);
    expect(passageInstead(improved, correction)?.id).toBe('b0');
    expect(passageInstead(book([{ text: 'Far away', sources: [{ pageIndex: 5, bbox: [0, 0, 1, 1], start: 0, end: 8 }] }]), correction)).toBeNull();
  });

  it('waits for pages that are still to come', () => {
    const correction = { ...correct(extracted, 'b0', 'Better words.') };
    correction.locator = { ...correction.locator, source: [{ pageIndex: 7, boxes: [[0.1, 0.1, 0.9, 0.2]] }] };
    const upTo = (last: number) => ({ ...extracted, coverage: Array.from({ length: last + 1 }, (_, pageIndex) => ({ pageIndex, totalRuns: 0, inBlocks: 0, inRegions: 0, excluded: [], warnings: [] })) });
    expect(applyCorrections(upTo(3), [correction]).unplaced).toEqual([]);
    expect(applyCorrections(upTo(9), [correction]).unplaced).toEqual([correction]);
  });

  it('does not take other hyphens for the same wording', () => {
    const old = book(['a well known fact']);
    expect(applyCorrections(book(['a well-known fact']), [correct(old, 'b0', 'a famous fact')]).unplaced).toHaveLength(1);
  });

  it('corrects the passage inside a block that was joined with the next one', () => {
    const correction = correct(book(['First part here.']), 'b0', 'First part.');
    const joined = book(['First part here. Second part.']);
    expect(blockOf(applyCorrections(joined, [correction]).document, 'b0').text).toBe('First part. Second part.');
  });

  it('shows the newer of two wordings for one passage and reports the other', () => {
    const [older, newer] = [correct(extracted, 'b1', 'Older.'), correct(extracted, 'b1', 'Newer.')];
    const { document, unplaced } = applyCorrections(extracted, [older, newer]);
    expect(blockOf(document, 'b1').text).toBe('Newer.');
    expect(unplaced).toEqual([older]);
  });
});

describe('what hangs on the words', () => {
  const styled = book([{
    text: 'Watcr is H2O and tbis is wrong1 now',
    styles: [{ start: 10, end: 11, kind: 'subscript' }, { start: 17, end: 30, kind: 'strike' }],
    notes: [{ start: 30, end: 31, blockId: 'note' }],
    inlineRegions: [{ at: 31, bbox: [0, 0, 0.1, 0.1], pageIndex: 0, kind: 'icon' }],
  }]);
  const after = (text: string) => blockOf(applyCorrections(styled, [correct(styled, 'b0', text)]).document, 'b0');
  const words = ({ text }: TextBlock, { start, end }: { start: number; end: number }) => text.slice(start, end);

  it('moves with them', () => {
    const block = after('Now water is H2O and this is wrong1 now');
    expect(block.styles!.map((style) => [style.kind, words(block, style)])).toEqual([['subscript', '2'], ['strike', 'this is wrong']]);
    expect(words(block, block.notes![0]!)).toBe('1');
    expect(block.text.slice(0, block.inlineRegions![0]!.at)).toBe('Now water is H2O and this is wrong1');
  });

  it('goes when they go, but never a picture', () => {
    const block = after('Water is wet');
    expect(block.styles).toBeUndefined();
    expect(block.notes).toBeUndefined();
    expect(block.inlineRegions).toHaveLength(1);
    expect(block.inlineRegions![0]!.at).toBeLessThanOrEqual(block.text.length);
  });

  it('keeps the lines and indents of verse', () => {
    const verse = book([{ text: 'Tiger, tiger\nburning brigbt\nin the night', lines: [{ start: 0, indent: 0 }, { start: 13, indent: 2 }, { start: 28, indent: 4 }] }]);
    const { document } = applyCorrections(verse, [correct(verse, 'b0', 'Tiger, tiger\nburning bright\n\nin the night')]);
    expect(blockOf(document, 'b0')).toMatchObject({
      text: 'Tiger, tiger\nburning bright\nin the night', lines: [{ start: 0, indent: 0 }, { start: 13, indent: 2 }, { start: 28, indent: 4 }],
    });
  });

  it('is typed text without stray line breaks', () => {
    expect(cleanWording(' one\r\ntwo   three\n', false)).toBe('one two three');
    expect(cleanWording('one \n\n two', true)).toBe('one\ntwo');
  });
});

function extractedText() { return blockOf(extracted, 'b0').text; }
