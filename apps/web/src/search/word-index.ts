import type { Query, Term } from './query.ts';
import { eachJoined, maxJoined, wordsOf } from './words.ts';

/**
 * Says where each word of a book stands. Words are counted through the whole book, with a gap
 * after each passage, so that no phrase reaches from one passage into the next.
 */
export type WordIndex = {
  /** Sorted lines of a word and where its places are in `places`: "\nword\tstart:end", ended by "\n". */
  words: string;
  /** For each word the differences between its places, seven bits to a byte. A word is written as position * 4 + words it spans - 1. */
  places: Uint8Array<ArrayBuffer>;
  /** Position of the first word of each passage, and after the last one the end. */
  starts: Uint32Array<ArrayBuffer>;
};

/**
 * Where a word or phrase stands, as one number: position * spanBase + words it spans - 1. Plain
 * numbers, because a common word has hundreds of thousands of places in a library.
 */
type Place = number;
const spanBase = 256;
const startOf = (place: Place) => Math.floor(place / spanBase);
const endOf = (place: Place) => startOf(place) + (place % spanBase) + 1;

/** `first` and `last` count the words of the passage from 0, `last` is included. */
export type Match = { passage: number; first: number; last: number };

const passageGap = maxJoined;

function writeNumber(bytes: number[], value: number) {
  let rest = value;
  while (rest > 127) {
    bytes.push((rest & 127) | 128);
    rest >>>= 7;
  }
  bytes.push(rest);
}

export function buildWordIndex(passages: readonly string[]): WordIndex {
  const found = new Map<string, number[]>();
  const add = (key: string, position: number, count: number) => {
    const place = position * 4 + count - 1;
    const places = found.get(key);
    if (places) places.push(place);
    else found.set(key, [place]);
  };
  const starts = new Uint32Array(passages.length + 1);
  let position = 0;
  passages.forEach((passage, index) => {
    starts[index] = position;
    const words = wordsOf(passage);
    words.forEach(({ key }, at) => add(key, position + at, 1));
    eachJoined(words, (key, first, count) => add(key, position + first, count));
    position += words.length + passageGap;
  });
  starts[passages.length] = position;

  const bytes: number[] = [];
  let words = '';
  for (const key of [...found.keys()].sort()) {
    const start = bytes.length;
    let before = 0;
    // A joined word is found after the words behind it.
    for (const place of found.get(key)!.sort((a, b) => a - b)) {
      writeNumber(bytes, place - before);
      before = place;
    }
    words += `\n${key}\t${start.toString(36)}:${bytes.length.toString(36)}`;
  }
  return { words: `${words}\n`, places: Uint8Array.from(bytes), starts };
}

function readPlaces(bytes: Uint8Array, start: number, end: number, into: Place[]) {
  let written = 0;
  for (let at = start; at < end;) {
    let value = 0;
    let shift = 0;
    let byte: number;
    do {
      byte = bytes[at]!;
      at += 1;
      value |= (byte & 127) << shift;
      shift += 7;
    } while (byte > 127);
    written += value;
    into.push((written >>> 2) * spanBase + (written & 3));
  }
}

const ascending = (a: number, b: number) => a - b;

/** Everywhere a word stands, or every word that begins with it. */
function placesOf({ words, places: bytes }: WordIndex, key: string, isOpen: boolean): Place[] {
  const wanted = isOpen ? `\n${key}` : `\n${key}\t`;
  const places: Place[] = [];
  let lines = 0;
  for (let at = words.indexOf(wanted); at >= 0 && words.startsWith(wanted, at);) {
    const next = words.indexOf('\n', at + 1);
    const [start = '', end = ''] = words.slice(words.indexOf('\t', at) + 1, next).split(':');
    readPlaces(bytes, parseInt(start, 36), parseInt(end, 36), places);
    lines += 1;
    at = next;
  }
  return lines > 1 ? places.sort(ascending) : places;
}

/** The first of the sorted places at or after a position. */
function firstFrom(places: readonly Place[], position: number) {
  let low = 0;
  let high = places.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (places[middle]! < position * spanBase) low = middle + 1;
    else high = middle;
  }
  return low;
}

function phrasePlaces(index: WordIndex, words: readonly string[], isOpen: boolean): Place[] {
  let phrase = placesOf(index, words[0]!, isOpen && words.length === 1);
  for (let next = 1; next < words.length && phrase.length > 0; next += 1) {
    const following = placesOf(index, words[next]!, isOpen && next === words.length - 1);
    phrase = phrase.flatMap((place) => {
      const longer: Place[] = [];
      const end = endOf(place);
      for (let at = firstFrom(following, end); at < following.length && startOf(following[at]!) === end; at += 1) {
        longer.push(place + (following[at]! % spanBase) + 1);
      }
      return longer;
    });
  }
  return phrase;
}

function termPlaces(index: WordIndex, { spellings, isOpen }: Term): Place[] {
  const [first = [], ...others] = spellings.map((words) => phrasePlaces(index, words, isOpen));
  const places = others.some(({ length }) => length > 0) ? [...first, ...others.flat()].sort(ascending) : first;
  // “To-day” begins with "to", and so does "today". That is still one place.
  let before = -1;
  return places.filter((place) => {
    const start = startOf(place);
    const isNew = start !== before;
    before = start;
    return isNew;
  });
}

type Stretch = { start: number; end: number };

/** The shortest stretch of a passage with all terms in it. */
function shortestStretch(terms: readonly (readonly Place[])[]): Stretch {
  const all = terms.flatMap((places, term) => places.map((place) => ({ place, term }))).sort((a, b) => a.place - b.place);
  const latest = new Map<number, Place>();
  let best: Stretch | null = null;
  for (const { place, term } of all) {
    latest.set(term, place);
    if (latest.size < terms.length) continue;
    const start = Math.min(...[...latest.values()].map(startOf));
    const end = Math.max(...[...latest.values()].map(endOf));
    if (!best || end - start < best.end - best.start) best = { start, end };
  }
  return best!;
}

/** The passage that a word belongs to. */
function passageOf(starts: Uint32Array, position: number) {
  let low = 0;
  let high = starts.length - 2;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (starts[middle]! <= position) low = middle;
    else high = middle - 1;
  }
  return low;
}

/** The passages that have all terms, in order. The rarest term decides which ones are looked at. */
function passagesWithAll(starts: Uint32Array, terms: readonly (readonly Place[])[]) {
  const [rarest, ...others] = [...terms].sort((a, b) => a.length - b.length);
  let passages = [...new Set(rarest!.map((place) => passageOf(starts, startOf(place))))];
  for (const places of others) {
    passages = passages.filter((passage) => {
      const next = places[firstFrom(places, starts[passage]!)];
      return next !== undefined && startOf(next) < starts[passage + 1]!;
    });
  }
  return passages;
}

/**
 * One term gives a match at each place. Several terms give one match for each passage that has all
 * of them. `matches` holds the first ones in reading order, `total` counts all.
 */
export function findMatches(index: WordIndex, query: Query, limit: number): { total: number; matches: Match[] } {
  const { starts } = index;
  const toMatch = (passage: number, { start, end }: Stretch): Match => (
    { passage, first: start - starts[passage]!, last: end - 1 - starts[passage]! }
  );
  if (query.length === 0) return { total: 0, matches: [] };
  const terms: Place[][] = [];
  for (const term of query) {
    const places = termPlaces(index, term);
    if (places.length === 0) return { total: 0, matches: [] };
    terms.push(places);
  }
  if (terms.length === 1) {
    const [places = []] = terms;
    const matches = places.slice(0, limit).map((place) => (
      toMatch(passageOf(starts, startOf(place)), { start: startOf(place), end: endOf(place) })
    ));
    return { total: places.length, matches };
  }
  const passages = passagesWithAll(starts, terms);
  const matches = passages.slice(0, limit).map((passage) => toMatch(passage, shortestStretch(terms.map((places) => (
    places.slice(firstFrom(places, starts[passage]!), firstFrom(places, starts[passage + 1]!))
  )))));
  return { total: passages.length, matches };
}

/** Every place of one passage that belongs to any term, as offsets in its text, merged and in order. */
export function markedParts(passage: string, query: Query): { start: number; end: number }[] {
  const index = buildWordIndex([passage]);
  const words = wordsOf(passage);
  const parts: { start: number; end: number }[] = [];
  for (const place of query.flatMap((term) => termPlaces(index, term)).sort(ascending)) {
    const from = words[startOf(place)]!.start;
    const to = words[endOf(place) - 1]!.end;
    const previous = parts.at(-1);
    if (previous && from <= previous.end) previous.end = Math.max(previous.end, to);
    else parts.push({ start: from, end: to });
  }
  return parts;
}
