import { isTextBlock } from './model.ts';
import type { Block, DocumentAdvice, PageCoverage } from './model.ts';

const wordsIn = (text: string) => text.match(/[\p{L}\p{N}]+/gu)?.length ?? 0;
const pageOf = (block: Block) => block.sources[0]?.pageIndex;

/**
 * Tells when a document as a whole is better opened as its original pages. Single pages have their
 * own notes. The limits lie far from the books and papers that were measured: at most a quarter of
 * their pages held formulas on lines of their own, and at most 41% of their words were in pictures.
 * In mathematics it was more than two thirds of the pages. Reports made of tables pass the second limit.
 */
export function adviseOn(blocks: readonly Block[], coverage: readonly PageCoverage[]): DocumentAdvice | null {
  const pages = coverage.length;
  const reasons: DocumentAdvice['reasons'] = [];
  const formulas = new Set(blocks.flatMap((block) => block.type === 'region' && block.kind === 'equation' ? [pageOf(block)] : []));
  if (formulas.size >= 3 && formulas.size >= pages * 0.5) reasons.push('mathematics');

  let [inText, inPictures] = [0, 0];
  for (const block of blocks) {
    if (isTextBlock(block)) inText += wordsIn(block.text);
    else inPictures += wordsIn(block.extractedText);
  }
  const isMost = (count: number) => pages >= 3 && count >= pages * 0.4;
  const isUnread = ({ warnings }: PageCoverage) => warnings.some((warning) => warning === 'ocr-required' || warning === 'ocr-failed' || warning === 'low-confidence-ocr');
  if (inPictures > inText) reasons.push('mostly-pictures');
  if (isMost(coverage.filter(isUnread).length)) reasons.push('poor-scan');
  if (isMost(coverage.filter(({ warnings }) => warnings.includes('uncertain-order')).length)) reasons.push('uncertain-order');
  return reasons.length > 0 ? { view: 'original', reasons } : null;
}
