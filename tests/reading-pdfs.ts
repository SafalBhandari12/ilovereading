import { writePdf } from './reflow-pdf';

/** One text on a page, from its left edge and base line in points. */
type Words = { text: string; x: number; y: number; size?: number; font?: 'F1' | 'F2' | 'F3' };
/** A page is its texts, or `scan` for a page that is only a picture and has to be recognized. */
export type PdfPage = readonly Words[] | 'scan';
type Entry = { title: string; page: number };

const show = ({ text, x, y, size = 11, font = 'F1' }: Words) => (
  `BT /${font} ${size} Tf ${x} ${y} Td (${text.replace(/[\\()]/g, '\\$&')}) Tj ET`
);
const stream = (body: string, entries = '') => `<< ${entries}/Length ${body.length} >>\nstream\n${body}\nendstream`;

/** Dark bars on white, so that there is something to recognize. */
function scanImage() {
  const [width, height] = [320, 420];
  const pixels = Array.from({ length: height }, (_, y) => Array.from({ length: width }, (_, x) => (
    y % 30 < 12 && x > 30 && x < 290 && (x * 7 + y) % 11 < 5 ? '\x00' : '\xff'
  )).join('')).join('');
  return stream(pixels, `/Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /DeviceGray /BitsPerComponent 8 `);
}

/** Pages of 612 × 792 points in Helvetica (F1), its bold (F2) and its italic face (F3), with a table of contents if there are `chapters`. */
export function makePdf(name: string, pages: readonly PdfPage[], chapters: readonly Entry[] = []) {
  const [firstPage, firstEntry] = [8, 8 + pages.length * 2];
  const pageRef = (index: number) => `${firstPage + index * 2} 0 R`;
  const buffer = writePdf([
    `<< /Type /Catalog /Pages 2 0 R${chapters.length > 0 ? ' /Outlines 3 0 R' : ''} >>`,
    `<< /Type /Pages /Kids [${pages.map((_, index) => pageRef(index)).join(' ')}] /Count ${pages.length} >>`,
    chapters.length > 0 ? `<< /Type /Outlines /First ${firstEntry} 0 R /Last ${firstEntry + chapters.length - 1} 0 R /Count ${chapters.length} >>` : '<< >>',
    ...['Helvetica', 'Helvetica-Bold', 'Helvetica-Oblique'].map((font) => `<< /Type /Font /Subtype /Type1 /BaseFont /${font} >>`),
    scanImage(),
    ...pages.flatMap((page, index) => [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R /F2 5 0 R /F3 6 0 R >> /XObject << /Scan 7 0 R >> >> /Contents ${firstPage + 1 + index * 2} 0 R >>`,
      stream(page === 'scan' ? 'q 612 0 0 792 0 0 cm /Scan Do Q' : page.map(show).join('\n')),
    ]),
    ...chapters.map(({ title, page }, index) => (
      `<< /Title (${title}) /Parent 3 0 R /Dest [${pageRef(page)} /Fit]${index > 0 ? ` /Prev ${firstEntry + index - 1} 0 R` : ''}${index < chapters.length - 1 ? ` /Next ${firstEntry + index + 1} 0 R` : ''} >>`
    )),
  ]);
  return { name, mimeType: 'application/pdf', buffer };
}

const syllables = 'ba ko li men ro sta vi dor han pel tur we nas fi gol cam'.split(' ');
/** No two words are the same, so that any few of them tell where they stand in the book. */
const wordAt = (index: number) => [index >> 12, index >> 8, index >> 4, index].map((part) => syllables[part & 15]!).join('');

/** A page of prose. Each paragraph names its page, so that a test can tell where it is. */
export function prosePage(index: number, { heading, lines = 40 }: { heading?: string; lines?: number } = {}): Words[] {
  let word = index * 700;
  const next = () => wordAt(word += 1);
  return Array.from({ length: lines }, (_, line): Words => {
    const y = 720 - line * 14;
    if (heading && line === 0) return { text: heading, x: 50, y: y + 8, size: 20, font: 'F2' };
    const isStart = line % 5 === 0 || (heading !== undefined && line === 1);
    let text = isStart ? `Page ${index + 1} part ${Math.floor(line / 5) + 1}` : next();
    while (text.length < (line % 5 === 4 ? 40 : 84)) text += ` ${next()}`;
    return { text: line % 5 === 4 ? `${text}.` : text, x: isStart ? 66 : 50, y };
  });
}

export const poem = [
  ['The lamp burns low above the stair,', 'And no one comes to trim the light;', 'The clock has told the empty air', 'Its hours, and will not count the night.'],
  ['A step is heard, or was it rain', 'That fell upon the garden wall?', 'I listened, and it came again,', 'And then it did not come at all.'],
  ['The harbour bell across the bay', 'Rang once for those who sailed at dawn,', 'And once for those who chose to stay', 'And watched until the sails were gone.'],
] as const;

/** Two pages of a poem. The second stanza goes over the end of the first page, and every second line is set in. */
export function poemPdf() {
  const [first, second, third] = poem;
  const lines = (own: readonly string[], top: number, from = 0) => own.map((text, index) => ({ text, x: (index + from) % 2 === 1 ? 172 : 150, y: top - index * 15 }));
  return makePdf('poem.pdf', [
    [{ text: 'The Lamp', x: 150, y: 215, size: 18, font: 'F2' }, ...lines(first, 170), ...lines(second.slice(0, 3), 95)],
    [...lines(second.slice(3), 720, 1), ...lines(third, 675), ...lines(first, 600), ...lines(third, 525)],
  ]);
}

/** Prose with the mark of a footnote, and its note in small type at the foot of the page. */
export function footnotePdf() {
  const [body, foot] = [prosePage(0, { lines: 20 }), 90];
  return makePdf('footnote.pdf', [[
    ...body,
    { text: 'The keeper wrote the hour in the log', x: 66, y: 400 }, { text: '1', x: 251, y: 405, size: 7 },
    { text: 'and went down to the boats before it', x: 260, y: 400 }, { text: 'was light, as he had done on every morning of that year.', x: 50, y: 386 },
    { text: '1', x: 50, y: foot + 3, size: 6 }, { text: 'The log is lost. A copy of it was found in the church.', x: 55, y: foot, size: 8 },
  ], prosePage(1)]);
}

/** A page whose foot holds one note of `paragraphs` paragraphs, and the start of the next note. */
export function longNotePdf(paragraphs: number) {
  const note = Array.from({ length: paragraphs }, (_, index): Words[] => [
    { text: `${index === 0 ? 'The log' : `Paragraph ${index + 1} of the note`} is lost, and nobody in the village has looked for it since the church was shut and`, x: index === 0 ? 55 : 62, y: 330 - index * 24, size: 8 },
    { text: `the boats were sold to a dealer from the south. Here ends part ${index + 1}.`, x: 50, y: 320 - index * 24, size: 8 },
  ]).flat();
  return makePdf('long-note.pdf', [[
    ...prosePage(0, { lines: 20 }),
    { text: 'The keeper wrote the hour in the log', x: 66, y: 400 }, { text: '1', x: 251, y: 405, size: 7 },
    { text: 'and went down to the boats before it', x: 260, y: 400 }, { text: 'was light', x: 50, y: 386 }, { text: '2', x: 95, y: 391, size: 7 },
    { text: 'as he had done on every morning of that year.', x: 104, y: 386 },
    { text: '1', x: 50, y: 333, size: 6 }, ...note,
    { text: '2', x: 50, y: 329 - paragraphs * 24, size: 6 }, { text: 'In winter he slept until nine.', x: 55, y: 326 - paragraphs * 24, size: 8 },
  ], prosePage(1)]);
}

/** Formulas on lines of their own between some prose. */
export function formulaPage(index: number): Words[] {
  const prose = prosePage(index, { lines: 15 });
  return [...prose, ...['a = b + c', 'x + y = z', 'F = k x + m'].flatMap((text, line): Words[] => [
    { text, x: 270, y: 480 - line * 90, size: 12, font: 'F3' }, { ...prose[5 + line]!, x: 50, y: 440 - line * 90 },
  ])];
}

export const formulasPdf = (pageCount = 5) => makePdf('formulas.pdf', Array.from({ length: pageCount }, (_, index) => formulaPage(index)));

/** A page that is one paragraph without an end, and perhaps a footnote below it. */
export function runningPage(index: number, { note = false } = {}): Words[] {
  const lines = Array.from({ length: 42 }, (_, line): Words => ({
    text: `on page ${index + 1} in line ${line + 1} the keeper of the light went down to the quay and wrote the hour of each boat`.slice(0, 86),
    x: 50, y: 720 - line * 14,
  }));
  return note ? [
    ...lines, { text: '1', x: 50, y: 93, size: 6 }, { text: `The log of page ${index + 1} is lost. A copy of it was found in the church.`, x: 55, y: 90, size: 8 },
  ] : lines;
}
