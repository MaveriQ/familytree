import { expect, test } from 'vitest';
import { layoutWhole } from '@/layout/whole';
import { expectedFrom, layoutProblems } from '../layout-checks';
import { adopted, bigFamily, cousins, doubleCousins, halfSiblings, makeTree, mixedSiblings, noParents, threeSpouses, uncleNiece } from '../fixtures/families';

test.each([cousins, threeSpouses, halfSiblings, adopted, noParents, doubleCousins, bigFamily, mixedSiblings, uncleNiece])(
  'whole tree rules hold %#', async (tree) =>
    expect(layoutProblems(await layoutWhole(tree), expectedFrom(tree, [...tree.people.keys()], []))).toEqual([]));
test('everyone is included, even without relatives', async () => {
  const t = makeTree({ a: { partners: ['P'], children: ['K'] }, b: { partners: ['Solo'] } });
  expect((await layoutWhole(t)).boxes.map(b => b.personId).sort()).toEqual(['K', 'P', 'Solo']);
});
test('finishes when someone is their own ancestor', async () => {
  const loop = makeTree({ a: { partners: ['B'], children: ['A'] }, b: { partners: ['A'], children: ['B'] } });
  expect((await layoutWhole(loop)).boxes).toHaveLength(2);
}, 5000);
