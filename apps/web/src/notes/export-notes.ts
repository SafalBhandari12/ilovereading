import type { Locator } from '../document/model';
import type { Annotation, HighlightColor } from '../storage/reading';
import { colorOf, kindOf, pageOf, shorten, sortByPlace, wordsOf } from './note-items';
import type { NoteKind } from './note-items';
import { texts } from './texts';

export type NotesOfBook = {
  title: string; author: string | null; pageCount: number | null;
  /** Of the PDF file. Finds the same book on another device. Null for a book that is not stored. */
  sha256: string | null;
  annotations: readonly Annotation[];
};

/** Format `reader-notes`, version 1. Described in docs/agents/notes.md. A change that old readers cannot take needs a new version. */
export type NotesFile = {
  format: 'reader-notes';
  version: 1;
  exportedAt: string;
  books: {
    title: string; author: string | null; pageCount: number | null; sha256: string | null;
    notes: {
      id: string; kind: NoteKind; quote: string; note: string | null; color: HighlightColor | null;
      /** Counted from 1. */
      page: number | null;
      createdAt: string; updatedAt: string; locator: Locator;
    }[];
  }[];
};

const isoDate = (at: number) => new Date(at).toISOString();

export function notesAsJson(books: readonly NotesOfBook[], now: number): string {
  const file: NotesFile = {
    format: 'reader-notes', version: 1, exportedAt: isoDate(now),
    books: books.map(({ title, author, pageCount, sha256, annotations }) => ({
      title, author, pageCount, sha256,
      notes: sortByPlace(annotations.map((annotation) => ({ annotation }))).map(({ annotation }) => ({
        id: annotation.id, kind: kindOf(annotation), quote: annotation.locator.quote.exact, note: annotation.note ?? null,
        color: colorOf(annotation), page: pageOf(annotation),
        createdAt: isoDate(annotation.createdAt), updatedAt: isoDate(annotation.updatedAt), locator: annotation.locator,
      })),
    })),
  };
  return `${JSON.stringify(file, null, 2)}\n`;
}

/** Characters that would turn words of a book into formatting. */
const escaped = (line: string) => line
  .replace(/[\\`*_[\]<>~|]/g, '\\$&')
  .replace(/^(\s*)([#+=-])/, '$1\\$2')
  .replace(/^(\s*\d+)([.)])/, '$1\\$2');

const linesOf = (text: string) => text.split(/\r?\n/).map(escaped);

function noteAsMarkdown(annotation: Annotation) {
  const page = pageOf(annotation);
  const color = colorOf(annotation);
  const facts = [page === null ? texts.noPlace : texts.page(page), texts.kinds[kindOf(annotation)], ...(color ? [texts.colors[color]] : [])];
  const quote = wordsOf(annotation);
  return [
    `**${facts.join(' · ')}**`,
    ...(quote ? [linesOf(quote).map((line) => `> ${line}`).join('\n')] : []),
    // Two spaces keep the line breaks of the note.
    ...(annotation.note ? [linesOf(annotation.note).join('  \n')] : []),
  ].join('\n\n');
}

export function notesAsMarkdown(books: readonly NotesOfBook[], day: string): string {
  const parts = books.map(({ title, author, annotations }) => [
    `## ${escaped(title)}`,
    ...(author ? [escaped(texts.markdownBy(author))] : []),
    ...sortByPlace(annotations.map((annotation) => ({ annotation }))).map(({ annotation }) => noteAsMarkdown(annotation)),
  ].join('\n\n'));
  return `${[`# ${texts.markdownTitle}`, texts.markdownDate(day), ...parts].join('\n\n')}\n`;
}

/** A name that every system accepts. */
export function exportName(title: string | null, day: string, ending: 'md' | 'json') {
  const subject = shorten((title ?? texts.fileAllBooks).replace(/[\p{Cc}\p{Cf}\\/:*?"<>|.]+/gu, ' '), 60).replace(/…$/, '').trim();
  return `${texts.fileName} - ${subject || texts.unknownBook} - ${day}.${ending}`;
}
