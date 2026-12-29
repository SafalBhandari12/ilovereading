import { describe, expect, it } from 'vitest';
import { booksToContinue, findBooks, fold, noFilters, searchTextOf } from './find-books';
import type { Filters, ShelfFacts } from './find-books';

function book(title: string, change: Partial<ShelfFacts> & { words?: string[] } = {}): ShelfFacts {
  const { words = [], ...facts } = change;
  return {
    id: title, title, author: null, status: 'unread', progress: { pagesRead: 0, pageCount: 0, percent: 0 }, isFavorite: false,
    collectionIds: [], tagIds: [], addedAt: 0, readAt: null, searchText: searchTextOf([title, change.author, ...words]), ...facts,
  };
}
const titles = (books: ShelfFacts[], filters: Partial<Filters> = {}, order: Parameters<typeof findBooks>[2] = 'title') => (
  findBooks(books, { ...noFilters, ...filters }, order).map(({ title }) => title)
);

describe('search', () => {
  const shelf = [
    book('Válka s mloky', { author: 'Karel Čapek', words: ['Science fiction'] }), book('Die Straße', { author: 'Jørgen Łuk' }),
    book('हिन्दी की किताब'), book('Emma', { author: 'Jane Austen', words: ['Favourites', 'Romance'] }), book('L’Étranger'),
  ];
  it.each([
    ['capek valka', 'Válka s mloky'], ['ČAPEK', 'Válka s mloky'], ['strasse', 'Die Straße'], ['STRASSE jorgen luk', 'Die Straße'], ['किताब', 'हिन्दी की किताब'],
    ['romance austen', 'Emma'], ["l'etranger", 'L’Étranger'], ['  science   FICTION ', 'Válka s mloky'],
  ])('finds %j', (query, title) => expect(titles(shelf, { query })).toEqual([title]));
  it('needs every word, and keeps the vowel signs of Hindi apart', () => {
    expect(titles(shelf, { query: 'capek emma' })).toEqual([]);
    expect(titles(shelf, { query: 'कताब' })).toEqual([]);
    expect(titles(shelf)).toHaveLength(5);
  });
  it('folds the same text in both normal forms alike', () => expect(fold('é')).toBe(fold('e\u0301')));
});

it('filters by status, favourite, collection and tag together', () => {
  const shelf = [
    book('A', { status: 'reading', isFavorite: true, collectionIds: ['c'] }), book('B', { status: 'reading', tagIds: ['t'], collectionIds: ['c'] }), book('C', { isFavorite: true }),
  ];
  expect(titles(shelf, { status: 'reading' })).toEqual(['A', 'B']);
  expect(titles(shelf, { status: 'favorites' })).toEqual(['A', 'C']);
  expect(titles(shelf, { status: 'reading', collectionId: 'c', tagId: 't' })).toEqual(['B']);
});

it('sorts in every order', () => {
  const percent = (value: number) => ({ pagesRead: value, pageCount: 100, percent: value });
  const shelf = [
    book('Part 10', { author: 'Zola', addedAt: 1, readAt: 5, progress: percent(10) }), book('part 2', { addedAt: 3, progress: percent(90) }),
    book('Éclair', { author: 'austen', addedAt: 2, readAt: 9 }),
  ];
  expect(titles(shelf, {}, 'title')).toEqual(['Éclair', 'part 2', 'Part 10']);
  expect(titles(shelf, {}, 'author')).toEqual(['Éclair', 'Part 10', 'part 2']);
  expect(titles(shelf, {}, 'added')).toEqual(['part 2', 'Éclair', 'Part 10']);
  expect(titles(shelf, {}, 'recent')).toEqual(['Éclair', 'Part 10', 'part 2']);
  expect(titles(shelf, {}, 'progress')).toEqual(['part 2', 'Part 10', 'Éclair']);
});

it('continues with begun books that are not finished', () => {
  const shelf = [book('A', { readAt: 1 }), book('B', { readAt: 3, status: 'finished' }), book('C', { readAt: 2 }), book('D')];
  expect(booksToContinue(shelf, 5).map(({ title }) => title)).toEqual(['C', 'A']);
});

it('is quick with 1,000 books', () => {
  const shelf = Array.from({ length: 1000 }, (_, index) => book(`Book number ${index}`, { author: `Author ${index % 90}` }));
  const start = performance.now();
  expect(titles(shelf, { query: 'number 99' })).toContain('Book number 99');
  expect(performance.now() - start).toBeLessThan(100);
});
