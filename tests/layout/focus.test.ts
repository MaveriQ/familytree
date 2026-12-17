import { expect, test } from 'vitest';
import { focusMembers } from '@/layout/focus-members';
import { layoutFocus } from '@/layout/focus';
import type { Tree } from '@/domain/types';
import { expectedFrom, layoutProblems } from '../layout-checks';
import { adopted, bigFamily, cousins, doubleCousins, halfSiblings, makeTree, mixedSiblings, noParents, threeSpouses, uncleNiece } from '../fixtures/families';

const problems = (tree: Tree, who: string, opened = new Set<string>()) => {
  const m = focusMembers(tree, who, opened);
  return layoutProblems(layoutFocus(tree, who, opened), expectedFrom(tree, [...m.rows.keys()], m.folds));
};
test.each([
  [cousins, 'Adam'], [cousins, 'Omar'], [cousins, 'Kareem'], [threeSpouses, 'Sami'], [threeSpouses, 'Bea'],
  [halfSiblings, 'Zed'], [halfSiblings, 'Yan'], [adopted, 'Dan'], [noParents, 'Gina'], [doubleCousins, 'Quin'],
  [bigFamily, 'Adam'], [bigFamily, 'Lina'], [mixedSiblings, 'Zed'],
])('layout rules hold %#', (tree, who) => expect(problems(tree, who)).toEqual([]));
test('opening a fold keeps everyone in the right family', () => {
  expect(problems(bigFamily, 'Adam', new Set(['siblings:Adam:f2:birth']))).toEqual([]);
  expect(problems(mixedSiblings, 'Zed', new Set(['siblings:Zed:f2:birth']))).toEqual([]);
});
test('expected links are what a person would draw', () => {
  expect(expectedFrom(halfSiblings, ['Yan', 'Zed', 'Aida'], [])).toEqual(
    { people: ['Yan', 'Zed', 'Aida'], folds: [], couples: [], children: ['f1>Zed', 'f2>Yan'] });
  expect(expectedFrom(cousins, ['Kareem', 'Adam', 'Noor', 'Rana', 'Salma'], [])).toMatchObject(
    { couples: ['f4'], children: ['f1>Rana', 'f1>Salma', 'f2>Adam', 'f3>Noor', 'f4>Kareem'] });
});
test('the checker notices a missing person, a missing line and a moved line', () => {
  const good = layoutFocus(cousins, 'Adam', new Set());
  const m = focusMembers(cousins, 'Adam', new Set());
  const want = expectedFrom(cousins, [...m.rows.keys()], m.folds);
  expect(layoutProblems({ ...good, boxes: good.boxes.slice(1) }, want)).not.toEqual([]);
  expect(layoutProblems({ ...good, lines: good.lines.slice(1) }, want)).not.toEqual([]);
  const moved = good.lines.map((l, i) => i ? l : { ...l, points: l.points.map(([x, y]) => [x + 40, y] as [number, number]) });
  expect(layoutProblems({ ...good, lines: moved }, want)).not.toEqual([]);
});
test('half-siblings start from different points on their shared parent', () => {
  const xs = layoutFocus(halfSiblings, 'Yan', new Set()).junctions.map(j => j.x);
  expect(Math.abs(xs[0] - xs[1])).toBe(24);
});
test('uncle and niece', () => expect(problems(uncleNiece, 'Salma')).toEqual([]));
test('cousin marriage', () => {
  const l = layoutFocus(cousins, 'Adam', new Set());
  const f4 = l.lines.find(x => x.familyId === 'f4' && x.kind === 'couple')!;
  expect(f4).toMatchObject({ related: true, label: { text: 'married · first cousins' } });
  expect(l.lines.find(x => x.familyId === 'f2' && x.kind === 'couple')).toMatchObject({ related: false });
});
test('adoption is dashed', () => {
  const l = layoutFocus(adopted, 'Dan', new Set());
  expect(l.lines.filter(x => x.kind === 'child' && x.people[0] === 'Dan').map(x => x.dashed).sort()).toEqual([false, true]);
});
test('alone', () => {
  const l = layoutFocus(makeTree({ a: { partners: ['Solo'] } }), 'Solo', new Set());
  expect([l.boxes.length, l.lines.length]).toEqual([1, 0]);
});

const finite = (l: ReturnType<typeof layoutFocus>) =>
  [...l.boxes.flatMap(b => [b.x, b.y]), ...Object.values(l.bounds)].every(Number.isFinite);
test('a child whose only parent is the grandparents\' child gets real positions', () => {
  const t = makeTree({ b: { partners: ['Rana'], children: ['Adam'] }, a: { partners: ['Omar', 'Huda'], children: ['Rana', 'Adam:adopted'] } });
  for (const who of ['Omar', 'Adam', 'Rana']) expect(finite(layoutFocus(t, who, new Set()))).toBe(true);
});
// Known unresolved: a line that has to pass beside a box in the row between its ends goes through it.
// Shown to Haris as unresolved. When fixed, this test starts passing and the suite says so.
test.fails('uncle and niece, seen from the husband (Musa)', () => expect(problems(uncleNiece, 'Musa')).toEqual([]));
test.fails('grandparents adopt a grandchild, seen from a grandparent', () => {
  const t = makeTree({ f1: { partners: ['Omar', 'Huda'], children: ['Rana', 'Adam:adopted'] }, f2: { partners: ['Tariq', 'Rana'], children: ['Adam'] } });
  expect(problems(t, 'Omar')).toEqual([]);
});
