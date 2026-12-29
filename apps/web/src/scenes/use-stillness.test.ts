import { expect, it } from 'vitest';
import { isWeakDevice } from './use-stillness';

const device = (hints: object) => ({ hardwareConcurrency: 8, ...hints }) as Navigator;

it('lets the picture stand still on weak devices only', () => {
  expect(isWeakDevice(device({}))).toBe(false);
  expect(isWeakDevice(device({ deviceMemory: 4 }))).toBe(false);
  expect(isWeakDevice(device({ deviceMemory: 2 }))).toBe(true);
  expect(isWeakDevice(device({ hardwareConcurrency: 2 }))).toBe(true);
  expect(isWeakDevice(device({ connection: { saveData: true } }))).toBe(true);
});
