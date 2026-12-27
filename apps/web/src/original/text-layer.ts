import { AbortException, AnnotationMode, TextLayer } from 'pdfjs-dist';
import type { PDFPageProxy } from 'pdfjs-dist';
import type { NormBox, SourcePage } from '../document/model';
import { GlyphMatcher } from '../document/match-glyphs';
import type { Drawn } from '../document/match-glyphs';
import { readOperators } from '../document/read-operators';
import type { Direction, PageText, TextPiece } from './page-text';
import { placeRuns } from './stored-text';

const maxItems = 20_000;
/** How far type reaches above and below its baseline, as in document/extract-page.ts. */
const [ascent, descent] = [0.8, -0.2];

type TextItem = { str: string; fontName: string; transform: number[]; width: number; height: number; hasEOL: boolean };
type TextStyle = { vertical?: boolean };
type FileText = { items: TextItem[]; styles: Record<string, TextStyle>; lang: string | null };

/** The text that the file holds, cut off where a page has more than any reader could select. */
async function readFileText(page: PDFPageProxy, signal: AbortSignal): Promise<FileText> {
  const reader = page.streamTextContent({ includeMarkedContent: false }).getReader();
  // PDF.js only stops its worker when it is given an error of its own.
  const cancel = () => { void reader.cancel(new AbortException('The text is no longer needed.')).catch(() => undefined); };
  signal.addEventListener('abort', cancel, { once: true });
  const text: FileText = { items: [], styles: {}, lang: null };
  try {
    while (text.items.length < maxItems) {
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) return text;
      Object.assign(text.styles, value.styles);
      text.lang ??= value.lang;
      text.items.push(...value.items.filter((item: object) => 'str' in item) as TextItem[]);
    }
    cancel();
    return text;
  } finally {
    signal.removeEventListener('abort', cancel);
    reader.releaseLock();
  }
}

let sharedRuler: CanvasRenderingContext2D | null = null;

/** Measures text. It draws nothing, so its canvas needs no pixels. */
function ruler() {
  if (sharedRuler) return sharedRuler;
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = 1;
  sharedRuler = canvas.getContext('2d');
  return sharedRuler;
}

/** Share of a text's width that its first characters take in the given font. */
function shareOf(text: string, count: number, font: string) {
  if (count <= 0) return 0;
  if (count >= text.length) return 1;
  const context = ruler();
  if (!context) return count / text.length;
  context.font = font;
  return context.measureText(text.slice(0, count)).width / (context.measureText(text).width || 1);
}

const clamp = (value: number) => Math.min(1, Math.max(0, value));

type Point = readonly [number, number];

/** Turns the drawn corners of a piece into its box on the unrotated page. */
function boxAround(points: readonly Point[], width: number, height: number): NormBox {
  const xs = points.map(([x]) => x / width);
  const ys = points.map(([, y]) => y / height);
  return [clamp(Math.min(...xs)), clamp(Math.min(...ys)), clamp(Math.max(...xs)), clamp(Math.max(...ys))];
}

/** A word that is off by less, in units of the type size, is hit all the same. */
const allowedDrift = 0.12;

/** Lets PDF.js place the text of the file over its picture, and remembers where each piece came from. */
export async function buildFileText(page: PDFPageProxy, container: HTMLElement, signal: AbortSignal): Promise<PageText | null> {
  const { items, styles, lang } = await readFileText(page, signal);
  if (!items.some(({ str }) => str.trim())) return null;
  const viewport = page.getViewport({ scale: 1, rotation: 0 });
  const { width, height } = viewport;
  const layer = new TextLayer({ textContentSource: { items, styles, lang } as never, container, viewport });
  await layer.render();
  signal.throwIfAborted();
  // PDF.js sizes its container for its own viewer. Here it fills the page.
  container.style.width = '';
  container.style.height = '';
  // Lengths of a page can be given in a larger unit than points.
  container.style.setProperty('--original-unit', String(page.userUnit || 1));

  let text = '';
  const pieces: TextPiece[] = [];
  const drawnBy = new Map<TextItem, Drawn[]>();
  const refits: (() => void)[] = [];
  for (const [index, item] of items.entries()) {
    const element = layer.textDivs[index];
    const node = element?.firstChild;
    const start = text.length;
    text += item.str + (item.hasEOL ? '\n' : '');
    if (!element || !(node instanceof Text)) continue;
    const [a, b, c, d, e, f] = item.transform as [number, number, number, number, number, number];
    const isVertical = styles[item.fontName]?.vertical === true;
    const [along, up] = [Math.hypot(a, b) || 1, Math.hypot(c, d) || 1];
    const [ux, uy, vx, vy] = [a / along, b / along, c / up, d / up];
    const size = item.height && !isVertical ? item.height : up;
    const angle = isVertical ? 90 : (360 - Math.round(Math.atan2(uy, ux) * 2 / Math.PI) * 90) % 360;
    const length = isVertical ? item.height : item.width;
    const font = `${element.style.getPropertyValue('--font-height') || '10px'} ${element.style.fontFamily || 'sans-serif'}`;

    /** Distance from the start of the piece, as a share of its length. */
    const edgeAt = (offset: number, isEnd: boolean) => {
      const glyph = drawnBy.get(item)?.[isEnd ? offset - 1 : offset];
      const [x, y] = glyph?.[isEnd ? 'to' : 'from'] ?? [NaN, NaN];
      const share = (isVertical ? f - y : (x - e) * ux + (y - f) * uy) / length;
      return Number.isFinite(share) ? share : shareOf(item.str, offset, font);
    };
    const piece: TextPiece = {
      node,
      text: item.str,
      start,
      direction: angle as Direction,
      boxBetween(from, to) {
        const [first, last] = [edgeAt(from, false) * length, edgeAt(to, true) * length];
        const corners: Point[] = isVertical
          ? [[e - size / 2, f - first], [e + size / 2, f - last]]
          : [first, last].flatMap((s) => [descent * size, ascent * size].map((t): Point => [e + s * ux + t * vx, f + s * uy + t * vy]));
        return boxAround(corners.map(([x, y]) => viewport.convertToViewportPoint(x, y) as unknown as Point), width, height);
      },
    };
    pieces.push(piece);
    if (isVertical) continue;
    refits.push(() => {
      const words = [...item.str.matchAll(/\S+\s*/g)].map(({ index: at, 0: word }) => ({ at, word, share: edgeAt(at, false) }));
      const isOff = words.some(({ at, share }) => Math.abs(share - shareOf(item.str, at, font)) * length > allowedDrift * size);
      if (!drawnBy.has(item) || !isOff || words[0]?.at !== 0) return;
      const context = ruler();
      const [left, top] = [parseFloat(element.style.left), parseFloat(element.style.top)];
      const unit = page.userUnit || 1;
      const parts = words.map(({ at, word, share }, number): TextPiece => {
        const part = element.cloneNode() as HTMLElement;
        const text = document.createTextNode(word);
        part.append(text);
        part.style.left = `${left + (100 * share * length * ux * unit) / width}%`;
        part.style.top = `${top - (100 * share * length * uy * unit) / height}%`;
        if (context) context.font = font;
        const natural = context?.measureText(word).width ?? 0;
        const room = ((words[number + 1]?.share ?? 1) - share) * length;
        if (natural > 0 && room > 0) part.style.setProperty('--scale-x', String(room / natural));
        element.before(part);
        return {
          node: text, text: word, start: start + at, direction: piece.direction,
          boxBetween: (from, to) => piece.boxBetween(from + at, to + at),
        };
      });
      element.remove();
      pieces.splice(pieces.indexOf(piece), 1, ...parts);
    });
  }

  let exact: Promise<void> | undefined;
  return {
    pageIndex: page.pageNumber - 1, origin: 'file', width, height, text, pieces,
    makeExact: () => exact ??= (async () => {
      const [x0 = 0, y0 = 0, x1 = 0, y1 = 0] = page.view;
      const operators = await page.getOperatorList({ annotationMode: AnnotationMode.DISABLE });
      const painted = readOperators(operators, [Math.min(x0, x1), Math.min(y0, y1), Math.max(x0, x1), Math.max(y0, y1)]);
      const glyphs = new GlyphMatcher(painted.glyphs);
      for (const item of items) {
        const found = item.str.trim() ? glyphs.find(item.str, item.transform[4]!, item.transform[5]!) : null;
        // Hyphens that PDF.js left out would shift every letter after them.
        if (found && found.text === item.str) drawnBy.set(item, found.drawn);
      }
    })(),
    refit() {
      if (drawnBy.size > 0) for (const refit of refits.splice(0)) refit();
    },
  };
}

const storedFont = 'sans-serif';

/** Lays the words of a stored page over its picture, so that a scan can be selected like any page. */
export function buildStoredText(page: SourcePage, container: HTMLElement): PageText | null {
  const placed = placeRuns(page);
  if (placed.length === 0) return null;
  const context = ruler();
  let text = '';
  const parts: Node[] = [];
  const pieces = placed.map(({ run, text: words, left, top, length, thickness, direction, endsLine }): TextPiece => {
    const start = text.length;
    // The space reaches into the gap before the next word, so that a selection has no holes.
    const shown = endsLine ? words : `${words} `;
    text += endsLine ? `${words}\n` : shown;
    const element = document.createElement('span');
    element.setAttribute('role', 'presentation');
    element.dir = 'auto';
    const node = document.createTextNode(shown);
    element.append(node);
    const size = Math.max(1, thickness);
    if (context) context.font = `${size}px ${storedFont}`;
    const natural = context?.measureText(words).width || length || 1;
    Object.assign(element.style, {
      left: `${(100 * left) / page.width}%`, top: `${(100 * top) / page.height}%`, fontFamily: storedFont,
    });
    element.style.setProperty('--font-height', `${size}px`);
    element.style.setProperty('--scale-x', String(length / natural));
    if (direction !== 0) element.style.setProperty('--rotate', `${direction}deg`);
    parts.push(element);
    if (endsLine) parts.push(document.createElement('br'));
    return {
      node, text: shown, start, direction,
      boxBetween(from, to) {
        const [xMin, yMin, xMax, yMax] = run.bbox;
        const [first, last] = [from, to].map((offset) => shareOf(words, Math.min(offset, words.length), `20px ${storedFont}`)) as [number, number];
        const [w, h] = [xMax - xMin, yMax - yMin];
        switch (direction) {
          case 0: return [xMin + first * w, yMin, xMin + last * w, yMax];
          case 90: return [xMin, yMin + first * h, xMax, yMin + last * h];
          case 180: return [xMax - last * w, yMin, xMax - first * w, yMax];
          case 270: return [xMin, yMax - last * h, xMax, yMax - first * h];
        }
      },
    };
  });
  container.style.setProperty('--original-unit', '1');
  container.append(...parts);
  return {
    pageIndex: page.pageIndex, origin: 'stored', width: page.width, height: page.height, text, pieces,
    makeExact: () => Promise.resolve(),
    refit: () => undefined,
  };
}

/** Recognized words are used for a page as soon as it has any, because the text in the file is then missing or wrong. */
export const hasRecognizedText = (page: SourcePage | null | undefined): page is SourcePage => (
  page?.runs.some(({ origin }) => origin === 'ocr') ?? false
);
