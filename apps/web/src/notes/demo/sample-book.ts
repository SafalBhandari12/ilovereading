import type { ReflowDocument, TextBlock } from '../../document/model';

const passages = [
  ['heading', 'A walk along the river'],
  ['paragraph', 'Tlie river runs slowly past the mill, and the old miller counts the boats that go by. He has counted them since he was a boy, and he has never told anybody why.'],
  ['paragraph', 'In spring the water rises to the second step. In summer it falls so low that the children walk across, holding their shoes in their hands.'],
  ['heading', 'The mill'],
  ['paragraph', 'Nobody has ground corn there for forty years. The wheel still turns when the water is high, and at night the whole house trembles a little, like a cat that sleeps.'],
  ['paragraph', 'There is a room under the roof with a single window. From there you see the bend of the river, the church, and on clear days the sea.'],
] as const;

/** A short book of ten pages with text on the first six. `isImproved` reads a word right that was wrong before. */
export function sampleBook(isImproved = false): ReflowDocument {
  return {
    formatVersion: 1, revisionId: isImproved ? 'improved' : 'first', coverage: [],
    blocks: passages.map(([type, passage], pageIndex) => {
      const text = isImproved ? passage.replace('Tlie', 'The') : passage;
      const sources = Array.from({ length: Math.ceil(text.length / 60) }, (_, line) => {
        const [start, end] = [line * 60, Math.min(text.length, (line + 1) * 60)];
        return { pageIndex, bbox: [0.1, 0.1 + line * 0.04, 0.1 + (end - start) * 0.013, 0.13 + line * 0.04] as const, start, end };
      });
      return { id: `${isImproved ? 'n' : 'b'}${pageIndex}`, type, text, sources, origin: 'digital', confidence: null, ...(type === 'heading' && { level: 1 }) } as TextBlock;
    }),
  };
}

export const pageCount = 10;
export const chapters = [{ pageIndex: 0, level: 1 }, { pageIndex: 3, level: 1 }];
