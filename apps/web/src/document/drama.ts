import { middleOf, unionAll } from './geometry.ts';
import { segmentText, verticallyAligned } from './layout.ts';
import type { Segment } from './layout.ts';

/** A name in capitals, such as "FIRST WITCH." It has no small letters and no number. */
const nameInCapitals = /^[[⌜]?(?:\p{Lu}[\p{Lu}’'-]+|\p{Lu}(?= \p{Lu}{2}))(?:[ ,]{1,2}[\p{Lu}’'-]{2,}){0,3}[.:]?[\]⌝]?$/u;
/** Recognition reads some small capitals as small letters: "LoNGINUS." */
const inCapitals = (text: string) => {
  const letters = text.match(/\p{L}/gu) ?? [];
  const capitals = letters.filter((letter) => /\p{Lu}/u.test(letter)).length;
  return /^[[⌜]?\p{Lu}/u.test(text) && capitals >= 3 && capitals >= letters.length * 0.6 && letters.length > capitals ? text.toLocaleUpperCase('en') : text;
};
/** Fewer than this can be headings of a table or words set in capitals for weight. */
const [timesNamed, differentNames, speechesInAll, namesOnPage] = [3, 2, 12, 3];

const nameOf = (text: string) => inCapitals(text).replace(/[^\p{Lu}’' -]/gu, '').trim();

/**
 * Whether a few words far to the right end a line of verse that another character began. A column
 * would have its next line right above or below, and a gutter that no lines run across.
 */
function endsSharedLine(name: Segment, words: Segment, segments: readonly Segment[]) {
  const [start, by] = [words.box[0], words.size];
  const isColumn = segments.some((segment) => segment !== words && Math.abs(segment.box[0] - start) < by * 0.5 && Math.abs(middleOf(segment.box) - middleOf(words.box)) < by * 2);
  if (isColumn) return false;
  const places = Array.from({ length: Math.ceil((start - name.box[2]) / by) }, (_, index) => name.box[2] + (index + 0.5) * by).filter((place) => place < start);
  return places.every((place) => segments.filter(({ box }) => box[0] < place && box[2] > place).length >= 3);
}

/** What a character says stands right of the name on the same line, after a space of any width. */
function findSpeech(name: Segment, segments: readonly Segment[]) {
  const level = segments.filter((segment) => segment !== name && verticallyAligned(segment.box, name.box));
  if (level.some(({ box }) => box[0] < name.box[0])) return null;
  const [next] = level.sort((a, b) => a.box[0] - b.box[0]);
  if (!next || !/\p{Ll}/u.test(segmentText(next))) return null;
  return next.box[0] - name.box[2] < name.size * 8 || endsSharedLine(name, next, segments) ? next : null;
}

const isAlone = (name: Segment, segments: readonly Segment[]) => !segments.some((segment) => segment !== name && verticallyAligned(segment.box, name.box));

/**
 * Names of characters in a play: the same few names in capitals, again and again, each alone on
 * its line or in front of what the character says.
 */
export function findSpeakers(pages: readonly (readonly Segment[])[]): Set<string> {
  const counts = new Map<string, number>();
  for (const segments of pages) {
    const names = segments.filter((segment) => nameInCapitals.test(inCapitals(segmentText(segment))) && (isAlone(segment, segments) || findSpeech(segment, segments)))
      .map((segment) => nameOf(segmentText(segment)));
    // The titles of chapters return too, but not several times on one page.
    if (names.length >= namesOnPage) for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const names = [...counts].filter(([, count]) => count >= timesNamed);
  const speeches = names.reduce((total, [, count]) => total + count, 0);
  return new Set(names.length >= differentNames && speeches >= speechesInAll ? names.map(([name]) => name) : []);
}

export const isSpeaker = (text: string, names: ReadonlySet<string>) => names.size > 0 && nameInCapitals.test(inCapitals(text)) && names.has(nameOf(text));

/** What the character does stands behind the name, or alone in front of the words. */
const direction = /\s*[([][^()[\]]{2,60}[)\]][.:]?$/;

/** Puts each name and the first line of its speech into one line, so that no gutter is seen between names and speeches. */
export function joinSpeakers(segments: readonly Segment[], names: ReadonlySet<string>): Segment[] {
  if (names.size === 0) return [...segments];
  const taken = new Set<Segment>();
  const speeches = new Map<Segment, Segment>();
  for (const segment of segments) {
    const text = segmentText(segment);
    // A character who hardly speaks has a name at the same edge.
    const isName = isSpeaker(text, names) || (/[.:]$/.test(text) && nameInCapitals.test(inCapitals(text)) &&
      segments.some((other) => Math.abs(other.box[0] - segment.box[0]) < segment.size * 0.3 && isSpeaker(segmentText(other), names)));
    const rest = text.replace(direction, '');
    if (!isName && (rest === text || (rest !== '' && !isSpeaker(rest, names)))) continue;
    const speech = findSpeech(segment, segments);
    if (!speech || taken.has(speech)) continue;
    taken.add(speech);
    const inline = [...segment.inline ?? [], ...speech.inline ?? []];
    speeches.set(segment, {
      pieces: [...segment.pieces, ...speech.pieces], box: unionAll([segment.box, speech.box]), size: speech.size,
      ...(isName ? { opensEntry: true as const } : {}), ...(inline.length > 0 ? { inline } : {}),
    });
  }
  return segments.filter((segment) => !taken.has(segment)).map((segment) => speeches.get(segment) ?? segment);
}
