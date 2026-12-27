import type { DocumentAdvice } from '../document/model';

type Reason = DocumentAdvice['reasons'][number];

const reasons: Record<Reason, string> = {
  mathematics: 'This book has many formulas, and only its original pages show all of them exactly.',
  'mostly-pictures': 'Most words of this book are in tables and pictures, which do not adapt to your screen.',
  'poor-scan': 'This scan is hard to read, so many words of the text may be wrong.',
  'uncertain-order': 'The parts of many pages may be in the wrong order in the text.',
};

const pagesTo = ({ pages }: { pages: number }) => (pages === 1 ? 'Page 1 is' : `Pages 1 to ${pages} are`);

/** What the reader sees about the text of a book as a whole. */
export const bookTexts = {
  advice: (found: readonly Reason[]) => found.map((reason) => reasons[reason]).join(' '),
  originalFirst: 'That is why the original pages open first.',
  showOriginal: 'Show the original pages',
  keepText: 'Keep reading here',
  /** Why a page of the PDF cannot be shown as text yet. */
  notYet: (pageIndex: number, soFar: { pages: number }) => `Page ${pageIndex + 1} is not ready as text yet. ${pagesTo(soFar)}.`,
  soFar: (soFar: { pages: number }) => `${pagesTo(soFar)} ready to read as a book.`,
  /** For the panels, which would otherwise seem to speak about the whole book. */
  onlySoFar: ({ pages, pageCount }: { pages: number; pageCount: number }) => (
    `This is only about ${pages === 1 ? 'page 1' : `pages 1 to ${pages}`} of ${pageCount}. The other pages are not ready as text yet.`
  ),
  chaptersSoFar: (soFar: { pages: number }) => `Only ${soFar.pages === 1 ? 'page 1 is' : `pages 1 to ${soFar.pages} are`} ready as text yet. Later chapters are missing here.`,
  highlightNotYet: 'This page is not ready as text yet, so these words are marked only on the original page for now.',
  moreIsReady: 'More of this book is ready to read.',
  allIsReady: 'The text of the whole book is ready.',
  betterIsReady: 'A better version of the text is ready.',
  noteName: (mark: string) => `Footnote ${mark}`,
  showNote: (mark: string) => `Show footnote ${mark}`,
  close: 'Close',
};
