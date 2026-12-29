import type { InlineStyle, ReflowDocument, SourceSpan, TextBlock } from '../document/model';
import { snapToGrapheme, sourceBoxes } from '../reflow/locator';
import { diffLetters } from './text-diff';
import type { Piece } from './text-diff';

/**
 * What the reader typed, as it will be shown. Line breaks mean something only in verse and other text
 * that has line ends of its own. Everywhere else a paragraph stays one paragraph.
 */
export function cleanWording(typed: string, hasLines: boolean) {
  const text = typed.replace(/\r\n?/g, '\n').replace(/(?!\n)\p{Cc}/gu, ' ');
  if (!hasLines) return text.replace(/\s*\n\s*|\s{2,}/g, ' ').trim();
  return text.split('\n').map((line) => line.replace(/\s{2,}/g, ' ').trim()).filter(Boolean).join('\n');
}

type Side = 'start' | 'end';

/** Where an offset of the old text is in the new one. Null inside a rewritten piece, where nobody can say. */
function moved(pieces: readonly Piece[], at: number, side: Side): number | null {
  // At a border, a range begins with the piece after it and ends with the piece before it.
  const piece = side === 'start'
    ? pieces.find(({ from, to }) => at >= from && at < to)
    : pieces.find(({ from, to }) => at > from && at <= to);
  if (!piece) return at === 0 ? 0 : (pieces.at(-1)?.newTo ?? 0);
  if (piece.isSame) return piece.newFrom + at - piece.from;
  if (at === piece.from) return piece.newFrom;
  return at === piece.to ? piece.newTo : null;
}

/** A range whose two ends still have a place. */
function movedRange<T extends { start: number; end: number }>(pieces: readonly Piece[], range: T): T | null {
  const start = moved(pieces, range.start, 'start');
  const end = moved(pieces, range.end, 'end');
  return start !== null && end !== null && end > start ? { ...range, start, end } : null;
}

/** A line through text changes its meaning, so it stays on what is left of its words, if that is most of them. */
function movedStyle(pieces: readonly Piece[], style: InlineStyle): InlineStyle | null {
  const whole = movedRange(pieces, style);
  if (whole || style.kind !== 'strike') return whole;
  const kept = pieces.reduce((sum, { isSame, from, to }) => sum + (isSame ? Math.max(0, Math.min(to, style.end) - Math.max(from, style.start)) : 0), 0);
  if (kept < (style.end - style.start) / 2) return null;
  const start = moved(pieces, style.start, 'start') ?? pieces.find(({ to }) => style.start < to)!.newTo;
  const end = moved(pieces, style.end, 'end') ?? pieces.find(({ to }) => style.end <= to)!.newFrom;
  return end > start ? { ...style, start, end } : null;
}

/**
 * The places on the original page. Each unchanged word keeps exactly its place and a rewritten one gets
 * the place of the words it stands for, so highlights beside a correction are still found.
 */
function movedSources(document: ReflowDocument, block: TextBlock, pieces: readonly Piece[], text: string): SourceSpan[] {
  const share = (piece: Piece, at: number) => {
    if (piece.isSame) return piece.newFrom + at - piece.from;
    const wanted = piece.newFrom + Math.round(((at - piece.from) / (piece.to - piece.from)) * (piece.newTo - piece.newFrom));
    return snapToGrapheme(text, wanted, 'back');
  };
  const spans = block.sources.flatMap((span) => pieces.flatMap((piece): SourceSpan[] => {
    const start = Math.max(span.start, piece.from);
    const end = Math.min(span.end, piece.to);
    if (start >= end) return [];
    const isWhole = start === span.start && end === span.end;
    const bbox = isWhole ? span.bbox : sourceBoxes(document, [{ blockId: block.id, start, end }])[0]?.boxes[0] ?? span.bbox;
    return [{ pageIndex: span.pageIndex, bbox, start: share(piece, start), end: share(piece, end) }];
  })).filter(({ start, end }) => end > start);

  // Added words have no place of their own. They belong to the words before them, or else after them.
  for (const { isSame, newFrom, newTo } of pieces) {
    if (isSame || newFrom === newTo || spans.some(({ start, end }) => start < newTo && end > newFrom)) continue;
    const before = spans.filter(({ end }) => end <= newFrom).at(-1);
    const after = spans.find(({ start }) => start >= newTo);
    if (before) before.end = newTo;
    else if (after) after.start = newFrom;
  }
  const [first] = block.sources;
  return spans.length > 0 || !first ? spans : [{ ...first, start: 0, end: text.length }];
}

/** Every line of verse with the indent of the printed line it comes from. */
function movedLines(lines: NonNullable<TextBlock['lines']>, pieces: readonly Piece[], text: string) {
  const starts = [0, ...[...text.matchAll(/\n/g)].map(({ index }) => index + 1)];
  const indents = new Map(lines.map(({ start, indent }) => [moved(pieces, start, 'start'), indent]));
  return starts.map((start, index) => ({ start, indent: indents.get(start) ?? lines[Math.min(index, lines.length - 1)]?.indent ?? 0 }));
}

/** The block with other words in [start, end). Its id, type and place stay, and so does all that still fits the words. */
export function correctBlock(document: ReflowDocument, block: TextBlock, { start, end }: { start: number; end: number }, wording: string): TextBlock {
  const text = block.text.slice(0, start) + wording + block.text.slice(end);
  const pieces = diffLetters(block.text, text);
  const { styles, inlineRegions, lines, notes, ...rest } = block;
  const keptStyles = styles?.flatMap((style) => movedStyle(pieces, style) ?? []);
  const keptNotes = notes?.flatMap((note) => movedRange(pieces, note) ?? []);
  return {
    ...rest,
    text,
    sources: movedSources(document, block, pieces, text),
    ...(keptStyles?.length && { styles: keptStyles }),
    ...(keptNotes?.length && { notes: keptNotes }),
    // A picture is content, so it stays beside the nearest words.
    ...(inlineRegions && {
      inlineRegions: inlineRegions.map((region) => ({
        ...region, at: moved(pieces, region.at, 'start') ?? pieces.find(({ to }) => region.at < to)!.newTo,
      })),
    }),
    ...(lines && { lines: movedLines(lines, pieces, text) }),
  };
}
