import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { isTextBlock } from '../document/model';
import type { Block, InlineRegion, InlineStyle, PageCoverage, ReflowDocument } from '../document/model';
import { FactsContext } from './book-context';
import { bookFacts } from './book-facts';
import { coverageNotes } from './coverage-notes';
import { noteBlocks, noteStart } from './note-text';
import { PageContent } from './page-content';
import { wholeBlock } from './paginate';
import type { Fragment } from './paginate';
import { sampleDocument } from './test-support';

// Drawing needs a browser. Only the text is rendered here.
vi.mock('./source-render', () => ({ renderCrop: () => Promise.resolve() }));

function render(document: ReflowDocument, highlight?: { blockId: string; start: number; end: number }, height = 4000, form: Fragment['notice'] = 'full') {
  const { blocks } = document;
  const pages = new Map([[0, { width: 600, height, rotation: 0 }]]);
  const facts = bookFacts(document, pages);
  const fragments = blocks.flatMap((_, blockIndex) => wholeBlock(blocks, blockIndex, facts))
    .map((fragment) => (fragment.notice ? { ...fragment, notice: form } : fragment));
  return renderToStaticMarkup(createElement(FactsContext, { value: facts }, createElement(PageContent, {
    blocks, fragments, area: { width: 300, height: 500 },
    highlights: new Map(highlight ? [[highlight.blockId, [{ id: 'h', range: highlight }]]] : []),
  })));
}

const inside = (html: string, tag: string) => new RegExp(`<${tag}[^>]*>(.*)</${tag}>`).exec(html)?.[1];
const plain = (html = '') => html.replace(/<[^>]*>/g, '');

function styled(text: string, styles: InlineStyle[]) {
  const document = sampleDocument([{ id: 'a', text }]);
  const [block] = document.blocks;
  if (block && isTextBlock(block)) block.styles = styles;
  return document;
}

it('shows raised, lowered and struck text without changing its characters', () => {
  const text = 'You may must leave 106 of H2O 😀2.';
  const at = (part: string) => text.indexOf(part);
  const document = styled(text, [
    { start: at('must'), end: at('must') + 4, kind: 'strike' },
    { start: at('6'), end: at('6') + 1, kind: 'superscript' },
    { start: at('2O'), end: at('2O') + 1, kind: 'subscript' },
    { start: at('😀') + 2, end: at('😀') + 3, kind: 'superscript' },
  ]);
  const html = render(document);
  expect(html).toContain('<del>must</del>');
  expect(html).toContain('<sup>6</sup>');
  expect(html).toContain('H<sub>2</sub>O');
  expect(html).toContain('😀<sup>2</sup>');
  expect(plain(inside(html, 'p'))).toBe(text);
});

it('keeps one highlight around styled text', () => {
  const html = render(styled('10 6 apples', [{ start: 3, end: 4, kind: 'superscript' }]), { blockId: 'a', start: 0, end: 11 });
  expect(inside(html, 'mark')).toBe('10 <sup>6</sup> apples');
  expect(html.match(/<mark/g)).toHaveLength(1);
});

it('gives the bullet its own box and leaves the text whole', () => {
  const html = render(sampleDocument([{ id: 'a', type: 'listItem', text: '• The rack was dry.' }, { id: 'b', type: 'listItem', text: 'Drawn bullet' }]));
  expect(html).toContain('<span class="reflow-marker">• </span>The rack was dry.');
  expect(html).toContain('reflow-unmarked');
});

it('orders a picture, its caption and the link', () => {
  const html = render(sampleDocument([{ id: 'a', region: true }, { id: 'b', type: 'caption', text: 'Figure 1' }]));
  const order = ['reflow-crop', 'Figure 1', 'View original page'].map((part) => html.lastIndexOf(part));
  expect(order).toEqual([...order].sort((a, b) => a - b));
  expect(html.match(/<button/g)).toHaveLength(1);
});

it('puts the action beside a picture as low as a line', () => {
  const html = render(sampleDocument([{ id: 'a', region: true }, { id: 'b', text: 'Text' }]), undefined, 800);
  expect(html).toContain('data-action="beside"');
  expect(html).toContain('aria-label="View original page 1"');
  expect(html).not.toContain('reflow-region-action');
});

describe('pictures inside the text', () => {
  const picture = (at: number, extra: Partial<InlineRegion> = {}): InlineRegion => ({ at, bbox: [0.2, 0, 0.22, 0.02], pageIndex: 0, kind: 'mark', ...extra });

  function withPictures(text: string, pictures: InlineRegion[], type: 'paragraph' | 'listItem' = 'paragraph') {
    const document = sampleDocument([{ id: 'a', type, text }]);
    const [block] = document.blocks;
    if (block && isTextBlock(block)) block.inlineRegions = pictures;
    return document;
  }

  it('stand at their offset and add no characters', () => {
    const text = 'Add cup of oil.';
    const html = render(withPictures(text, [picture(4, { kind: 'fraction', extractedText: '3 4' })]));
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="Fraction, see original page. Text in it: 3 4"');
    expect(plain(html.slice(0, html.indexOf('role="img"')).replace(/<[^>]*$/, ''))).toBe('Add ');
    expect(plain(inside(html, 'p'))).toBe(text);
    // The gap in the text is on one side only.
    expect(html).toContain('reflow-gap-after');
    expect(html).not.toContain('reflow-gap-before');
  });

  it('are kept inside a highlight and beside styled text', () => {
    const document = withPictures('Add cup of oil.', [picture(4)]);
    const [block] = document.blocks;
    if (block && isTextBlock(block)) block.styles = [{ start: 4, end: 7, kind: 'strike' }];
    const html = render(document, { blockId: 'a', start: 0, end: 11 });
    expect(html.match(/<mark/g)).toHaveLength(1);
    expect(html.match(/role="img"/g)).toHaveLength(1);
    expect(html).toContain('<del>cup</del>');
    expect(plain(inside(html, 'mark'))).toBe('Add cup of ');
  });

  it('take the place of the bullet at the start, and claim nothing about a tick', () => {
    for (const type of ['listItem', 'paragraph'] as const) {
      const html = render(withPictures('The gas is off', [picture(0)], type));
      expect(html).toMatch(/<span class="reflow-marker"><span class="reflow-inline[^"]*"[^>]*aria-label="Tick box, see original page"[^>]*><\/span><\/span>The gas is off/);
      expect(html).toContain('--marker');
      expect(html).not.toContain('reflow-unmarked');
    }
  });

  it('are drawn once when they end the text', () => {
    expect(render(withPictures('The gas is off', [picture(14)])).match(/role="img"/g)).toHaveLength(1);
  });
});

describe('what is missing', () => {
  const coverage = (pageIndex: number, warnings: PageCoverage['warnings']): PageCoverage => ({
    pageIndex, warnings, totalRuns: 1, inBlocks: 1, inRegions: 0, excluded: [],
  });

  it('is said where the text of a damaged page ends', () => {
    const document = sampleDocument([{ id: 'a', text: 'Before.' }, { id: 'b', text: 'Whole page.' }]);
    document.blocks[1]!.sources[0]!.pageIndex = 1;
    document.coverage = [coverage(0, ['page-damaged']), coverage(1, []), coverage(2, ['page-damaged'])];
    const html = render(document);
    const order = ['Before.', 'PDF page 1 is damaged', 'View original page 1', 'Whole page.', 'PDF page 3 is damaged'].map((part) => html.indexOf(part));
    expect(order.every((at) => at >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it('is said at the very place when it is known, instead of an empty picture', () => {
    const document = sampleDocument([{ id: 'a', text: 'Before.' }, { id: 'b', region: true }, { id: 'c', text: 'After.' }]);
    const region = document.blocks[1]!;
    document.coverage = [coverage(0, ['page-damaged', 'graphics-omitted', 'annotations-not-in-text'])];
    if (region.type !== 'region') throw new Error('Expected a picture.');
    region.loss = 'picture';
    let html = render(document);
    expect(html).toContain('A picture on PDF page 1 could not be read, so it is missing here.');
    expect(html).not.toContain('reflow-crop');
    expect(html.match(/PDF page 1 is damaged/g)).toHaveLength(1);

    region.loss = 'annotation';
    html = render(document);
    expect(html).toContain('reflow-crop');
    expect(html).toContain('A form entry, comment or stamp, shown as on PDF page 1. It is not in the text.');
    expect(html).not.toContain('are only on the original page');
  });
});

describe('what may be wrong', () => {
  function doubtful(samples: Parameters<typeof sampleDocument>[0]) {
    const document = sampleDocument(samples);
    document.coverage = [{ pageIndex: 0, warnings: ['uncertain-order'], totalRuns: 1, inBlocks: 1, inRegions: 0, excluded: [] }];
    return document;
  }
  const sentence = 'On PDF page 1, the order of the text may be wrong.';

  it('is said before the text and outside of it', () => {
    const html = render(doubtful([{ id: 'a', text: 'First words.' }, { id: 'b', text: 'More.' }]));
    const order = ['role="note"', sentence, 'View original page 1', '<p data-block-index="0"', 'First words.'].map((part) => html.indexOf(part));
    expect(order.every((at) => at >= 0)).toBe(true);
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(html).toMatch(/role="note" aria-label="Notice from the reader, not part of the book"/);
    // Whatever counts, selects or copies text looks at elements with a block only.
    expect(html.slice(0, html.indexOf('<p data-block-index'))).not.toContain('data-block');
    expect(html).toContain('class="reflow-paragraph reflow-noted"');
  });

  it('stands between lists, not in one', () => {
    const document = doubtful([{ id: 'a', type: 'listItem', text: '• One' }, { id: 'b', type: 'listItem', text: '• Two' }]);
    document.blocks[0]!.sources[0]!.pageIndex = 1;
    expect(render(document)).toMatch(/<ul>.*One.*<\/ul><div data-notice="1".*role="note".*<\/div><ul>.*Two.*<\/ul>/);
  });

  it('leaves room for itself above a picture as high as the page', () => {
    const height = (document: ReflowDocument) => Number(/block-size:(\d+)px/.exec(render(document, undefined, 800))?.[1]);
    const document = doubtful([{ id: 'a', type: 'heading', text: 'Title' }, { id: 'b', region: true }, { id: 'c', text: 'Text.' }]);
    document.blocks[1]!.sources[0]!.bbox = [0, 0, 0.3, 1];
    const plain = sampleDocument([]);
    expect(height(document)).toBeLessThan(height({ ...plain, blocks: document.blocks }) - 80);
  });

  it('has a short form that still tells a screen reader everything', () => {
    const html = render(doubtful([{ id: 'a', text: 'Words.' }]), undefined, 800, 'compact');
    expect(html).toContain(`<p class="reflow-hidden">${sentence}</p>`);
    expect(html).toContain('Text may be wrong. View original page 1');
  });
});

it('shows a damaged page as a picture only when no text of it could be read', () => {
  const document = sampleDocument([{ id: 'a', text: 'Breaks off' }, { id: 'b', region: true }, { id: 'c', region: true }]);
  document.blocks.forEach((block, index) => {
    if (index === 2) block.sources[0]!.pageIndex = 1;
    if (block.type === 'region') Object.assign(block, { kind: 'page', loss: 'content' });
  });
  document.coverage = [0, 1].map((pageIndex) => ({
    pageIndex, warnings: ['page-damaged'], totalRuns: 1, inBlocks: 1, inRegions: 0, excluded: [],
  }));
  const html = render(document);
  expect(html.match(/reflow-crop/g)).toHaveLength(1);
  const order = ['Breaks off', 'PDF page 1 is damaged. Text or pictures may be missing from here on.', 'reflow-crop',
    'PDF page 2 is damaged, so text or pictures may be missing here.'].map((part) => html.indexOf(part));
  expect(order.every((at) => at >= 0)).toBe(true);
  expect(order).toEqual([...order].sort((a, b) => a - b));
  expect(coverageNotes(document).filter(({ kind }) => kind === 'picture').map(({ text }) => text))
    .toEqual(['Shown as a picture of the whole page: PDF page 2.']);
});

it('gives text that the source set apart a blank line instead of an indent', () => {
  const document = sampleDocument([{ id: 'a', text: 'Close.' }, { id: 'b', text: 'Next to it.' }, { id: 'c', text: 'Set apart.' }]);
  document.blocks[1]!.sources = [{ pageIndex: 0, bbox: [0.1, 0.025, 0.9, 0.045], start: 0, end: 11 }];
  document.blocks[2]!.sources = [{ pageIndex: 0, bbox: [0.1, 0.09, 0.9, 0.11], start: 0, end: 10 }];
  const classes = [...render(document).matchAll(/<p[^>]*class="([^"]*)"/g)].map(([, names]) => names);
  expect(classes).toEqual(['reflow-paragraph', 'reflow-paragraph reflow-indented', 'reflow-paragraph']);
});

describe('verse', () => {
  const poem = 'The lamp burns low\nAnd no one comes\nto trim the light';
  const lines = [{ start: 0, indent: 0 }, { start: 19, indent: 2 }, { start: 36, indent: 0 }];
  const verse = (more = {}) => {
    const document = sampleDocument([{ id: 'p', text: 'Prose.' }, { id: 'a', text: poem }, { id: 'b', text: 'Prose again.' }]);
    Object.assign(document.blocks[1]!, { lines, ...more });
    return document;
  };

  it('gives each line an element of its own and keeps every character', () => {
    const html = render(verse());
    expect(html.match(/<span class="reflow-line"[^>]*>[^<]*<\/span>/g)).toEqual([
      '<span class="reflow-line">The lamp burns low\n</span>', '<span class="reflow-line" style="--indent:2em">And no one comes\n</span>',
      '<span class="reflow-line">to trim the light</span>',
    ]);
    expect(plain(/<p data-block-index="1"[^>]*>(.*?)<\/p>/s.exec(html)?.[1])).toBe(poem);
    // Neither the poem nor the prose after it opens like a paragraph that goes on.
    expect(html).not.toContain('reflow-indented');
    expect(render(verse({ continuesLines: true }))).toContain('reflow-verse-on');
  });

  it('keeps a highlight over a line end exact', () => {
    const html = render(verse(), { blockId: 'a', start: 9, end: 22 });
    expect(html.match(/<mark[^>]*>[^<]*<\/mark>/g)?.map(plain)).toEqual(['burns low\n', 'And']);
  });

  it('goes on in the middle of a line on the next page', () => {
    const { blocks } = verse();
    const fragment = { blockIndex: 1, start: 23, end: poem.length, isStart: false, isEnd: true, above: 0, below: 0 };
    const html = renderToStaticMarkup(createElement(PageContent, { blocks, fragments: [fragment], area: { width: 300, height: 500 } }));
    expect(html).toContain('<span class="reflow-line reflow-line-rest" style="--indent:2em">no one comes\n</span>');
    expect(plain(html)).toBe(poem.slice(23));
  });
});

it('makes the mark of a footnote a control and leaves the text whole', () => {
  const document = styled('The ferry left.3 Nobody saw it.', [{ start: 15, end: 16, kind: 'superscript' }]);
  Object.assign(document.blocks[0]!, { notes: [{ start: 15, end: 16, blockId: 'n' }] });
  const html = render(document);
  expect(html).toContain('role="button" tabindex="0" aria-label="Show footnote 3"');
  expect(html).toContain('<sup>3</sup></span>');
  expect(plain(inside(html, 'p'))).toBe('The ferry left.3 Nobody saw it.');
  expect([noteStart('3 See the log.', '3'), noteStart('*See the log.', '*'), noteStart('12. See', '12')]).toEqual([2, 1, 4]);
});

describe('the paragraphs of a footnote', () => {
  type Placed = { id: string; text: string; top: number; left?: number; line?: number; page?: number; type?: 'paragraph' | 'heading' | 'listItem' };
  const blocks = (...placed: Placed[]): Block[] => placed.map(({ id, text, top, left = 0.1, line = 0.01, page = 0, type = 'paragraph' }) => ({
    id, text, ...(type === 'heading' ? { type, level: 2 as const } : { type }), origin: 'digital' as const, confidence: null,
    sources: [{ pageIndex: page, bbox: [left, top, left + 0.35, top + line], start: 0, end: text.length }],
  }));
  const idsOf = (...after: Placed[]) => noteBlocks(blocks({ id: 'body', text: 'Text.', top: 0.5, line: 0.014 }, { id: 'n1', text: '1 See the log.', top: 0.8 }, ...after), 'n1').map(({ id }) => id);

  it('are the ones right below it in the same type, up to the next note', () => {
    expect(idsOf({ id: 'a', text: 'It is lost.', top: 0.815 }, { id: 'b', text: 'So is the boat.', top: 0.83 }, { id: 'n2', text: '2 In winter.', top: 0.845 }, { id: 'c', text: 'More.', top: 0.86 }))
      .toEqual(['n1', 'a', 'b']);
    expect(idsOf({ id: 'a', text: '1890 was the year.', top: 0.815 })).toEqual(['n1', 'a']);
  });
  it('are not the text of the next column, of the next page or in other type', () => {
    expect(idsOf({ id: 'a', text: 'Next column.', top: 0.1, left: 0.55 })).toEqual(['n1']);
    expect(idsOf({ id: 'a', text: 'Beside it.', top: 0.815, left: 0.55 })).toEqual(['n1']);
    expect(idsOf({ id: 'a', text: 'Next page.', top: 0.815, page: 1 })).toEqual(['n1']);
    expect(idsOf({ id: 'a', text: 'Large.', top: 0.815, line: 0.014 })).toEqual(['n1']);
    expect(idsOf({ id: 'a', text: 'Heading', top: 0.815, type: 'heading' })).toEqual(['n1']);
  });
  it('are none when the note is not there', () => expect(noteBlocks(blocks({ id: 'a', text: 'Text.', top: 0 }), 'n1')).toEqual([]));
});

it('tells the numbers of pages, lines and paragraphs apart', () => {
  const document = sampleDocument([{ id: 'a', text: 'Text.' }]);
  document.coverage = [{
    pageIndex: 0, warnings: [], totalRuns: 4, inBlocks: 1, inRegions: 0,
    excluded: [
      { text: '5', bbox: [0, 0, 1, 1], reason: 'page-number', isLineNumber: true }, { text: '7', bbox: [0, 0, 1, 1], reason: 'page-number' },
      { text: '12', bbox: [0, 0, 1, 1], reason: 'page-number', isLineNumber: true, isParagraphNumber: true },
    ],
  }];
  expect(coverageNotes(document).map(({ text }) => text)).toEqual([
    'Printed page numbers on PDF page 1.', 'Printed line numbers on PDF page 1.', 'Printed paragraph numbers on PDF page 1.',
  ]);
});
