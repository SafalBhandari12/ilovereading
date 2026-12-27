import { expect, test } from 'vitest';
import { namesWithout } from './waiting-files';

test('each file that was added takes away one name only', () => {
  expect(namesWithout(['a.pdf', 'b.pdf', 'a.pdf'], ['a.pdf', 'other.pdf'])).toEqual(['b.pdf', 'a.pdf']);
  expect(namesWithout(['a.pdf', 'a.pdf'], ['a.pdf', 'a.pdf'])).toEqual([]);
  expect(namesWithout(['a.pdf'], [])).toEqual(['a.pdf']);
});
