// Raise `indexFormat` in storage/search-records.ts after any change here. A stored index only answers
// a question that was cut into words in the same way.

/** A word of a passage. `start` and `end` are UTF-16 offsets in the passage as it is. */
export type Word = {
  key: string;
  start: number;
  end: number;
  /** Only a hyphen, an apostrophe or a broken line parts it from the next word: to-day, l’homme, 1,000. */
  joinsNext: boolean;
};

/** Marks that nobody sees or types. They stand inside words. */
const invisible = /[\u00ad\u200b-\u200d\u2060\ufeff]/g;
const wordPattern = /[\p{L}\p{M}\p{N}\u00ad\u200b-\u200d\u2060\ufeff]+/gu;
/**
 * Scripts that are written without spaces. Each character counts as a word there, and several as a phrase.
 * A half-width Japanese letter has its voice mark behind it as a character of its own.
 */
const unspaced = /(?:[\uff66-\uff9d][\uff9e\uff9f]?|[\u0e00-\u0eff\u1000-\u109f\u1780-\u17ff\u3005-\u30ff\u3400-\u9fff\uf900-\ufaff\u{20000}-\u{3ffff}])\p{M}*/gu;
const hasUnspaced = new RegExp(unspaced.source, 'u');

/** Accents, vowel points of scripts whose readers leave them out, and the stroke that stretches an Arabic word. In others such as Hindi the marks are letters. */
const accents = /[\u0300-\u036f\u0591-\u05c7\u0610-\u061a\u064b-\u065f\u0670\u0640]/g;
/** Letters that do not come apart into a plain letter and an accent. */
const plainLetters: Record<string, string> = {
  ß: 'ss', æ: 'ae', œ: 'oe', ø: 'o', ł: 'l', đ: 'd', ð: 'd', þ: 'th', ħ: 'h', ı: 'i', ς: 'σ',
};
const specialLetters = new RegExp(`[${Object.keys(plainLetters).join('')}]`, 'g');

/** One spelling for all ways to write a word: “Café”, “CAFE” and “cafe” with the ligature ﬁ or a soft hyphen in it. */
export function wordKey(word: string) {
  const lower = word.toLowerCase();
  if (/^[a-z0-9]+$/.test(lower)) return lower;
  return word.replace(invisible, '').normalize('NFKC').toLowerCase().normalize('NFD')
    .replace(accents, '').replace(specialLetters, (letter) => plainLetters[letter] ?? letter).normalize('NFC');
}

const singleJoiner = /^[-\u2010\u2011\u2012\u2212'\u2018\u2019\u201b\uff07]$/;
const brokenLine = /^[-\u2010]\s+$/;
const endsInDigit = /\p{N}$/u;
const startsWithDigit = /^\p{N}/u;

function areJoined(before: string, gap: string, after: string) {
  if (singleJoiner.test(gap) || brokenLine.test(gap)) return true;
  if (gap === ',') return endsInDigit.test(before) && startsWithDigit.test(after);
  // A soft hyphen at the end of a line belongs to the word before it.
  return before.endsWith('\u00ad') && /^\s+$/.test(gap);
}

export function wordsOf(passage: string): Word[] {
  // This apostrophe counts as a letter, and all others part two words.
  const text = passage.replace(/\u02bc/g, '’');
  const words: Word[] = [];
  let before = '';
  const add = (raw: string, start: number) => {
    const key = wordKey(raw);
    if (!key) return;
    const previous = words.at(-1);
    if (previous) previous.joinsNext = areJoined(before, text.slice(previous.end, start), raw);
    words.push({ key, start, end: start + raw.length, joinsNext: false });
    before = raw;
  };
  for (const { 0: raw, index } of text.matchAll(wordPattern)) {
    if (!hasUnspaced.test(raw)) {
      add(raw, index);
      continue;
    }
    let done = 0;
    for (const { 0: character, index: at } of raw.matchAll(unspaced)) {
      if (at > done) add(raw.slice(done, at), index + done);
      add(character, index + at);
      done = at + character.length;
    }
    if (done < raw.length) add(raw.slice(done), index + done);
  }
  return words;
}

export const isUnspaced = (key: string) => hasUnspaced.test(key);

/** The longest run of joined words that also counts as one word. */
export const maxJoined = 4;

/** Calls back for every run of joined words written as one, such as "today" for “to-day” and "example" for “exam-ple”. */
export function eachJoined(words: readonly Word[], found: (key: string, first: number, count: number) => void) {
  for (let first = 0; first < words.length - 1; first += 1) {
    let key = words[first]!.key;
    for (let last = first; words[last]!.joinsNext && last - first + 2 <= maxJoined; last += 1) {
      key += words[last + 1]!.key;
      found(key, first, last - first + 2);
    }
  }
}
