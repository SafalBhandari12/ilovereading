import { expect, test } from 'vitest';
import { staysGarbled } from './text-quality';

const line = 'The ferry left before the fog had lifted from the water.';
const broken = '\uE012\uE033\uE051\uE018';

test('a few signs without a name do not make a page of good text unreadable', () => {
  expect(staysGarbled([...Array<string>(40).fill(line), broken])).toBe(false);
  expect(staysGarbled([line, line])).toBe(false);
});

test('broken lines do, and so does a page of little else', () => {
  expect(staysGarbled([...Array<string>(40).fill(line), broken.repeat(12)])).toBe(true);
  expect(staysGarbled(['Page 4', broken])).toBe(true);
});
