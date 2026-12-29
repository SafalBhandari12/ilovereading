import type { ReadingStatus } from '../storage/library-records';

const language = 'en';
const number = new Intl.NumberFormat(language);
const plural = (count: number, one: string, many: string) => (count === 1 ? one : many.replace('#', number.format(count)));
const utc = { timeZone: 'UTC' } as const;
const shortDay = new Intl.DateTimeFormat(language, { ...utc, day: 'numeric', month: 'short' });
const longDay = new Intl.DateTimeFormat(language, { ...utc, weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const asDate = (day: string) => new Date(`${day}T00:00:00Z`);

export function duration(ms: number) {
  const minutes = Math.floor(ms / 60_000);
  if (ms <= 0) return '0 min';
  if (minutes < 1) return 'Under 1 min';
  const hours = Math.floor(minutes / 60);
  if (hours === 0) return `${minutes} min`;
  return minutes % 60 === 0 ? `${number.format(hours)} h` : `${number.format(hours)} h ${minutes % 60} min`;
}

const statuses: Record<ReadingStatus, string> = { unread: 'Not started', reading: 'Reading', finished: 'Finished' };

export const texts = {
  title: 'Statistics',
  intro: 'Your reading, counted and kept only on this device.',
  loading: 'Loading your statistics…',
  loadFailed: 'Your statistics could not be loaded. Nothing was changed.',
  tryAgain: 'Try again',
  timeNotSaved: 'Your reading time could not be saved. The app tries again while this book is open.',

  emptyTitle: 'Nothing to show yet',
  empty: 'Open a book and read for a while. Your reading time and the pages you read appear here.',
  toLibrary: 'Go to the library',

  today: 'Today',
  week: 'This week',
  all: 'All time',
  daysRead: (count: number) => plural(count, 'on 1 day', 'on # days'),

  history: 'Reading per day',
  range: 'Days to show',
  lastDays: (count: number) => `Last ${count} days`,
  noneInRange: (count: number) => `No reading in the last ${count} days.`,
  chart: (count: number, total: string) => `Bar chart of reading time in the last ${count} days, ${total} in all. The table below has the same numbers.`,
  asTable: 'Show as a table',
  day: 'Day',
  time: 'Reading time',
  shortDay: (day: string) => shortDay.format(asDate(day)),
  longDay: (day: string) => longDay.format(asDate(day)),
  scaleMark: (minutes: number) => (minutes < 60 ? `${minutes} min` : `${minutes / 60} h`),

  books: 'Books',
  finishedBooks: 'Finished books',
  noFinished: 'A book moves here when you have read about nine tenths of its pages, or when you mark it as finished in the library.',
  openBook: 'Open',
  status: statuses,
  chosen: 'set by you',
  pagesRead: (read: number, total: number) => `${number.format(read)} of ${number.format(total)} pages read`,
  noPages: 'No pages counted yet',
  percent: (percent: number) => `${percent}%`,
  progressOf: (title: string) => `Pages read of ${title}`,
  chaptersRead: (read: number, total: number) => `${number.format(read)} of ${number.format(total)} chapters read`,
  sessionCount: (count: number) => plural(count, '1 session', '# sessions'),
  noTime: 'No reading time recorded',

  sessions: 'Sessions',
  noSessions: 'No sessions recorded.',
  when: 'When',
  book: 'Book',
  deletedBook: 'Deleted book',
  moreSessions: 'Show more sessions',
  shownSessions: (shown: number, total: number) => (
    shown === total ? plural(total, '1 session', '# sessions') : `${number.format(shown)} of ${number.format(total)} sessions`
  ),

  howTitle: 'How this is counted',
  how: [
    'Time counts while a book is on screen and you use it. It stops when the tab is hidden, when the book is closed, and when nothing was touched for a while.',
    'With the app open in two tabs, only the one you used last counts.',
    'A page of the PDF counts as read after it was on screen for about 8 seconds. Jumping to the last page does not finish a book.',
    'A pause of more than 10 minutes, or midnight, begins a new session.',
  ],
  idle: 'Stop counting when nothing was touched for',
  minutes: (count: number) => plural(count, '1 minute', '# minutes'),
  idleSaved: 'Saved.',
  idleFailed: 'This setting could not be saved. Try again.',

  deleteAll: 'Delete all history',
  deleteBook: 'Delete history',
  deleteBookOf: (title: string) => `Delete history of ${title}`,
  confirmAll: 'Delete the reading time and the pages read of all books? Your books, notes and places in the books stay. This cannot be undone.',
  confirmBook: (title: string) => `Delete the reading time and the pages read of ${title}? The book, its notes and your place in it stay. This cannot be undone.`,
  confirm: 'Delete',
  cancel: 'Cancel',
  deletedAll: 'All history was deleted.',
  deletedBookHistory: (title: string) => `The history of ${title} was deleted.`,
  deleteFailed: 'The history was not deleted. Try again.',
};
