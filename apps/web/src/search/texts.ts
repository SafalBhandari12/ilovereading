import { formatCount } from '../storage/format';

const count = (number: number, one: string, many: string) => `${formatCount(number)} ${number === 1 ? one : many}`;

export const texts = {
  bookLabel: 'Search in this book',
  libraryLabel: 'Search inside your books',
  placeholder: 'A word or “a phrase”',
  hint: 'A word also finds longer words that begin with it. Put words in quotes to find them side by side. Capitals and accents make no difference.',
  privacy: 'The search runs on this device. What you type is not sent or saved.',
  searching: 'Searching…',
  results: (total: number) => count(total, 'result', 'results'),
  resultsInBooks: (total: number, books: number) => `${count(total, 'result', 'results')} in ${count(books, 'book', 'books')}`,
  noResults: 'No results',
  noResultsHint: 'Try fewer words, or only the beginning of a word.',
  noWords: 'Type at least one letter or number.',
  position: (current: number, total: number) => `${formatCount(current)} of ${formatCount(total)}`,
  first: (shown: number) => `Only the first ${formatCount(shown)} are listed. Add a word to narrow the search.`,
  previous: 'Previous result',
  next: 'Next result',
  more: 'Show more results',
  failed: 'The search stopped. Try again.',
  retry: 'Try again',
  resultList: 'Results',
  page: (pageIndex: number) => `Page ${formatCount(pageIndex + 1)}`,
  inPicture: 'In a picture or table',
  noChapter: 'Before the first chapter',
  notReady: 'This book cannot be searched yet. Its text is still being prepared.',
  partial: 'The rest of this book is still being prepared. Only the part that is ready is searched.',
  unreadPages: (pages: readonly number[]) => (
    pages.length === 1
      ? `The text of page ${pages[0]! + 1} could not be read, so it is not searched.`
      : `The text of ${formatCount(pages.length)} pages could not be read, so they are not searched: ${listPages(pages)}.`
  ),
  allInBook: (total: number) => `Show all ${formatCount(total)} in this book`,
  fewerInBook: 'Show fewer',
  inTitle: (title: string) => ` from ${title}`,
  moreBooks: (left: number) => `Show ${count(Math.min(left, 10), 'more book', 'more books')}`,
  noBooks: 'There are no books to search yet.',
  notSearchable: (books: number) => (books === 1 ? '1 book is not searchable yet' : `${formatCount(books)} books are not searchable yet`),
  notSearchableHint: 'Their text has not been prepared. Open a book and it is prepared while you read.',
  indexing: (books: number) => (books === 1 ? 'Making 1 book searchable…' : `Making ${formatCount(books)} books searchable…`),
  notIndexed: (books: number) => (books === 1 ? '1 book could not be made searchable' : `${formatCount(books)} books could not be made searchable`),
  notIndexedHint: 'The books themselves are fine. This can happen when the browser has no space left.',
  incomplete: (books: number) => (books === 1 ? '1 book is only partly searchable' : `${formatCount(books)} books are only partly searchable`),
  incompleteHint: 'Some of their pages could not be read as text.',
  incompletePages: (pages: number) => count(pages, 'page is missing', 'pages are missing'),
};

/** “3, 4, 9 and 12 more” */
function listPages(pages: readonly number[]) {
  const listed = 8;
  const shown = pages.slice(0, listed).map((pageIndex) => pageIndex + 1).join(', ');
  return pages.length > listed ? `${shown} and ${formatCount(pages.length - listed)} more` : shown;
}
