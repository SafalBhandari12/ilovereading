import type { TextRun } from './model.ts';

/** Below this confidence, a plain word is wrong about as often as right. */
const leastWordConfidence = 40;
/** One word below this proves little, but so many on one page do. */
const [doubtfulConfidence, manyDoubtful] = [65, 3];
/** Recognition is surer than this of nearly every real figure. */
const leastFigureConfidence = 88;

type Word = { text: string; confidence: number | null };

const wordsOf = (runs: readonly TextRun[]): Word[] =>
  runs.flatMap(({ text, confidence }) => text.split(/\s+/).filter(Boolean).map((word) => ({ text: word, confidence: confidence ?? null })));

/** A letter that runs into a figure, such as "L8" for "is". A code of the book itself would return. */
const isMixed = (text: string) => /^\p{L}{1,2}\d+\p{L}*$/u.test(text);

/** Whether recognition half doubts so many plain words of a page that it cannot have read them all well. */
export const hasManyDoubtfulWords = (runs: readonly TextRun[]) =>
  wordsOf(runs).filter(({ text, confidence }) => confidence !== null && confidence < doubtfulConfidence && /^\p{Ll}{3,}[.,;:]?$/u.test(text)).length >= manyDoubtful;

/**
 * Whether the words of a recognized passage hold one that was likely misread. Recognition doubts many
 * names, words in capitals, apostrophes and broken words that it reads well, so those prove nothing.
 */
export function hasMisreading(runs: readonly TextRun[], isUsedAgain: (word: string) => boolean) {
  const words = wordsOf(runs);
  return words.some(({ text, confidence }, index) => {
    if (confidence !== null && confidence < leastWordConfidence && /^\p{Ll}{4,}[.,;:]?$/u.test(text)) return true;
    const before = words[index - 1]?.text ?? '';
    if (!/^\p{Ll}{3,}/u.test(words[index + 1]?.text ?? '')) return false;
    const followsWord = /^\p{Ll}{3,}$/u.test(before);
    if (/^\d$/.test(text)) return followsWord && confidence !== null && confidence < leastFigureConfidence;
    // Behind a word with a capital, as in "Table A1", it is the name of something.
    return isMixed(text) && !isUsedAgain(text) && (followsWord || (/^\p{L}{3,}$/u.test(before) && !isUsedAgain(before)));
  });
}
