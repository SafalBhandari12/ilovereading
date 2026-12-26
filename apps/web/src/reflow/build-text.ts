import type { SourcePage } from '../document/model';
import { reconstruct } from '../document/reconstruct';
import { bookFacts } from './book-facts';
import type { BookText } from './open-book';
import type { SourcePageSize } from './source-geometry';

/** The size as displayed, which the saved page already knows. */
function sizeOf({ width, height, rotation = 0 }: SourcePage): SourcePageSize {
  return rotation % 180 === 0 ? { width, height, rotation } : { width: height, height: width, rotation };
}

const isUnreadable = ({ warnings }: SourcePage) => warnings.includes('text-unreadable') && warnings.includes('graphics-unreadable');

/** `unmeasured` are pages with pictures whose size only the PDF knows, because reading them failed. */
export function buildText(pages: readonly SourcePage[]): { text: BookText; unmeasured: number[] } {
  const document = reconstruct([...pages]);
  const picturePages = new Set(document.blocks.flatMap((block) => (
    (block.type === 'region' ? block.sources : block.inlineRegions ?? []).map(({ pageIndex }) => pageIndex)
  )));
  const shown = pages.filter(({ pageIndex }) => picturePages.has(pageIndex));
  const pageSizes = new Map(shown.filter((page) => !isUnreadable(page)).map((page) => [page.pageIndex, sizeOf(page)]));
  return {
    text: { document, facts: bookFacts(document, pageSizes) },
    unmeasured: shown.filter(isUnreadable).map(({ pageIndex }) => pageIndex),
  };
}
