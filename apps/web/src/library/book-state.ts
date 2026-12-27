import { isReadable, isUpToDate } from '../storage/book-pages';
import { explain } from '../storage/errors';
import type { StoredBook } from '../storage/library-db';
import type { BookHealth } from '../storage/recover';
import type { Background } from './background-work';
import { texts } from './texts';

export type TextState = {
  kind: 'ready' | 'waiting' | 'working' | 'off' | 'locked' | 'failed';
  words: string;
  /** Only while it is being prepared. */
  share?: number;
};

/** How far the text of a book is, in words that promise nothing. */
export function textStateOf(book: StoredBook, title: string, { isOn, work, isPaused, failed, asked }: Background): TextState {
  if (book.problem === 'unreadable-pdf') return { kind: 'failed', words: texts.text.unreadable };
  if (work?.bookId === book.id) return { kind: 'working', words: texts.text.working(work.done, work.total), share: work.done / Math.max(1, work.total) };
  if (isUpToDate(book)) return { kind: 'ready', words: texts.text.ready };
  const code = failed.get(book.id);
  const isDue = isOn || asked.has(book.id);
  if (isReadable(book)) return { kind: 'ready', words: isDue && !code && book.problem === null ? texts.text.improving : texts.text.ready };
  if (book.problem === 'password') return { kind: 'locked', words: texts.text.locked };
  if (code) return { kind: 'failed', words: texts.text.failed(explain(code, title)) };
  if (!isDue) return { kind: 'off', words: texts.text.off };
  return { kind: 'waiting', words: isPaused ? texts.text.paused : texts.text.waiting };
}

/** A problem with the file itself, which matters more than its text. */
export function fileProblemOf(book: StoredBook, health: BookHealth | undefined): string | null {
  if (health === 'missing') return texts.missingShort;
  if (health === 'damaged' || book.damaged) return texts.damagedShort;
  return book.problem === 'unreadable-pdf' ? texts.unreadableShort : null;
}
