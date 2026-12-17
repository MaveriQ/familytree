import { expect, test } from 'vitest';
import { coupleLabel, findKinship } from '@/domain/kinship';
import { adopted, cousins, doubleCousins, halfSiblings, makeTree, noParents, uncleNiece } from '../fixtures/families';

test.each([
  [cousins, 'Adam', 'Noor', 'first cousins'],
  [cousins, 'Tariq', 'Rana', null],
  [doubleCousins, 'Quin', 'Rosa', 'first cousins, and in other ways'],
  [uncleNiece, 'Musa', 'Salma', 'uncle and niece'],
  [uncleNiece, 'Salma', 'Musa', 'uncle and niece'],
  [halfSiblings, 'Zed', 'Yan', 'half siblings'],
  [noParents, 'Gina', 'Hal', 'siblings'],
  [adopted, 'Dan', 'Fay', null],
])('couple label %#', (tree, a, b, label) => expect(coupleLabel(tree, a, b)).toBe(label));

test('steps', () => {
  expect(findKinship(cousins, 'Kareem', 'Lina')).toMatchObject({ up: 2, down: 1, half: false, ways: 2 });
  expect(findKinship(cousins, 'Adam', 'Omar')).toMatchObject({ up: 2, down: 0, ways: 1 });
  expect(findKinship(cousins, 'Adam', 'Noor')).toMatchObject({ pathA: ['Adam', 'Rana'], pathB: ['Noor', 'Salma'] });
});
test('finishes when someone is their own ancestor', () => {
  const loop = makeTree({ a: { partners: ['B'], children: ['A'] }, b: { partners: ['A'], children: ['B'] } });
  expect(() => findKinship(loop, 'A', 'B')).not.toThrow();
}, 1000);
