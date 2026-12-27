import { isUnspaced, wordsOf } from './words.ts';

/** Words that have to follow each other. */
export type Term = {
  /** The same words written apart and, when a hyphen or an apostrophe joins them, as one. */
  spellings: string[][];
  /** The last word is only the beginning of one, so “read” finds “reading”. */
  isOpen: boolean;
};

/** All terms have to be in the same passage. */
export type Query = Term[];

export const maxQueryLength = 200;
const maxTerms = 12;
const quotes = /["\u201c\u201d\u201e\u201f\u00ab\u00bb\u300c\u300d]/;

function toTerm(text: string, isOpen: boolean): Term | null {
  const words = wordsOf(text);
  const last = words.at(-1);
  if (!last) return null;
  const apart = words.map(({ key }) => key);
  const joined: string[] = [];
  words.forEach(({ key }, index) => {
    if (words[index - 1]?.joinsNext) joined.push(joined.pop()! + key);
    else joined.push(key);
  });
  return {
    spellings: joined.length < apart.length ? [apart, joined] : [apart],
    // One letter begins too many words to be of use.
    isOpen: isOpen && last.key.length > 1 && !isUnspaced(last.key),
  };
}

/**
 * Text between quotes is a phrase of whole words. Every other word also finds longer words that
 * begin with it. A quote that is not closed yet is still being typed.
 */
export function parseQuery(input: string): Query {
  const parts = input.slice(0, maxQueryLength).split(quotes);
  const terms = parts.flatMap((part, index) => {
    if (index % 2 === 1) return [toTerm(part, index === parts.length - 1)];
    return part.split(/\s+/).map((word) => toTerm(word, true));
  });
  return terms.filter((term) => term !== null).slice(0, maxTerms);
}

/** Queries with the same key have the same results. */
export const queryKey = (query: Query) => JSON.stringify(query);
