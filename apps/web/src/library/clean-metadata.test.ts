import { describe, expect, it } from 'vitest';
import { cleanAuthor, cleanTitle } from './clean-metadata';

describe('titles found in a PDF', () => {
  it.each([
    'Microsoft Word - x.doc', 'Microsoft Word - Annual report', 'untitled', 'Untitled-1', 'untitled (2)', 'Document1', 'thesis_final.docx',
    'C:\\Users\\me\\book', '/home/me/book/main', 'https://example.org/a', '', '   ', '12345', '978-0-123-45678-9', 'tmp_4F2A91', 'PowerPoint Presentation',
    'CafÃ©', 'broken \ufffd', 'x'.repeat(400), 42, undefined, null,
  ])('ignores %j', (title) => expect(cleanTitle(title)).toBeNull());

  it.each([
    'War and Peace', '1984: A Novel', 'Pride\u0000 and\n Prejudice', 'Преступление и наказание', '紅樓夢', 'Emma', 'Testament', 'Documentary Film', 'Pages from a Diary',
    'Cover Her Face', 'The TeXbook', 'Catch-22', '1984', '2666', '家',
  ])('keeps %j', (title) => expect(cleanTitle(title)).not.toBeNull());

  it('makes one clean line', () => {
    expect(cleanTitle('  Pride\u0000 and\n Prejudice ')).toBe('Pride and Prejudice');
    expect(cleanTitle('"Emma"')).toBe('Emma');
    expect(cleanTitle('“Emma”')).toBe('Emma');
    expect(cleanTitle('[Emma (1815)]')).toBe('Emma (1815)');
  });

  it.each(['(500) Days of Summer (Script)', '"Yes" and "No"', '“Yes” and “No”', "'Tis Pity (A Play)", '[Sic] or (sic)'])('leaves brackets and quotes that are no pair in %j', (title) => {
    expect(cleanTitle(title)).toBe(title);
  });
});

describe('authors found in a PDF', () => {
  it.each(['Administrator', 'user', 'Microsoft Office User', 'jdoe42', 'me@example.org', 'unknown', 'www.site.com', '', 7])(
    'ignores %j', (author) => expect(cleanAuthor(author)).toBeNull(),
  );
  it.each(['Jane Austen', 'Voltaire', 'Лев Толстой', 'J. R. R. Tolkien', 'O. Henry'])('keeps %j', (author) => expect(cleanAuthor(author)).toBe(author));
});
