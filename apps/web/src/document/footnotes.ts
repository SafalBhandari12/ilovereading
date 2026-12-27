import { isTextBlock } from './model.ts';
import type { Block, NoteLink, TextBlock } from './model.ts';

const noteMark = /^(?:\d{1,3}|[*†‡§¶]{1,3})$/;

/** Units of more than one letter that are squared or cubed. "In" is also a word, so it needs a number before it. */
const unit = /(?:^|[^\p{L}])(?:[cdfkmnpµμ]m|[kMGT]?eV|[kMG]?Hz|sec|kg|(?<=\d\s?)(?:in|ft|yd|mi))$/u;

/** The mark that a note at the foot of a page opens with, raised or in small type. */
function openingMark({ text, styles = [], type }: TextBlock, isSmall: boolean) {
  if (type === 'heading' || type === 'caption') return null;
  const raised = styles.find(({ start, kind }) => start === 0 && kind === 'superscript');
  if (raised && noteMark.test(text.slice(0, raised.end))) return text.slice(0, raised.end);
  const plain = /^([*†‡§¶]{1,3}|\d{1,3})(?=[.)]?\s*[\p{L}"“‘([])/u.exec(text)?.[1];
  return plain && (isSmall || !/\d/.test(plain)) ? plain : null;
}

/**
 * Links the raised mark of a footnote to its note on the same page. A mark that stands there
 * twice, or that no single note answers, stays without a link: a wrong note is worse than none.
 */
export function linkFootnotes(blocks: readonly Block[], isSmall: (block: Block) => boolean) {
  const byPage = new Map<number, TextBlock[]>();
  for (const block of blocks) {
    if (!isTextBlock(block)) continue;
    for (const page of new Set(block.sources.map(({ pageIndex }) => pageIndex))) byPage.set(page, [...byPage.get(page) ?? [], block]);
  }
  for (const [page, own] of byPage) {
    const notes = own.flatMap((block, index) => {
      const mark = block.sources[0]!.pageIndex === page ? openingMark(block, isSmall(block)) : null;
      return mark ? [{ mark, block, index }] : [];
    });
    const references = own.flatMap((block, index) => (block.styles ?? []).flatMap(({ start, end, kind }) => {
      const mark = block.text.slice(start, end);
      const source = block.sources.find((span) => span.start <= start && span.end > start);
      const before = block.text.slice(0, start).trimEnd();
      // Raised numbers after a number or a single letter are powers.
      const isPower = (/(?:^|[^\p{L}])\p{L}$|\d$/u.test(before) && /\d/.test(mark)) || (/^[2-4]$/.test(mark) && unit.test(before));
      return kind === 'superscript' && start > 0 && noteMark.test(mark) && source?.pageIndex === page && !isPower ? [{ mark, start, end, block, index }] : [];
    }));
    for (const { mark, start, end, block, index } of references) {
      const answers = notes.filter((note) => note.mark === mark && note.index > index);
      if (answers.length !== 1 || references.filter((other) => other.mark === mark).length !== 1) continue;
      const link: NoteLink = { start, end, blockId: answers[0]!.block.id };
      block.notes = [...block.notes ?? [], link];
    }
  }
}
