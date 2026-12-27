import { expect, test } from 'vitest';
import { getNoteDrafts, saveNoteDraft } from './reading-notes';
import type { DraftPlace } from './reading-notes';

test('a book that is not stored keeps its unfinished notes in memory, by the same rules', async () => {
  const place: DraftPlace = new Map();
  const notes = async (id: string | null) => (await getNoteDrafts(place, id)).map(({ quote, note }) => `${quote}: ${note}`);
  for (const word of ['one', 'two', 'three', 'four', 'five', 'six']) await saveNoteDraft(place, null, word, { note: 'text', color: 'blue' });
  // The oldest is pushed out.
  expect(await notes(null)).toEqual(['six: text', 'five: text', 'four: text', 'three: text', 'two: text']);
  await saveNoteDraft(place, null, 'four', { note: 'newer', color: 'blue' });
  await saveNoteDraft(place, null, 'six', null);
  expect(await notes(null)).toEqual(['four: newer', 'five: text', 'three: text', 'two: text']);

  await saveNoteDraft(place, 'mark', 'one', { note: 'for the highlight', color: 'pink' });
  expect(await notes('mark')).toEqual(['one: for the highlight']);
  await saveNoteDraft(place, 'mark', 'one', null);
  expect(await notes('mark')).toEqual([]);
  expect(await notes(null)).toHaveLength(4);
});
