import { expect, test } from 'vitest';
import { generations, layoutWhole } from '@/layout/whole';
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

test.each([cousins, threeSpouses, halfSiblings, adopted, noParents, doubleCousins, bigFamily, mixedSiblings, uncleNiece])(
  'every generation is one line %#', async (tree) => {
    const gen = generations(tree);
    const y = new Map((await layoutWhole(tree)).boxes.map((b) => [b.personId, b.y]));
    const byGen = new Map<number, Set<number>>();
    for (const [id, g] of gen) byGen.set(g, (byGen.get(g) ?? new Set()).add(Math.round(y.get(id)!)));
    for (const ys of byGen.values()) expect(ys.size).toBe(1);                       // one line per generation
    const rows = [...byGen.entries()].sort((a, b) => a[0] - b[0]).map(([, ys]) => [...ys][0]);
    expect(rows).toEqual([...rows].sort((a, b) => a - b));                          // later generations are lower
    expect(new Set(rows).size).toBe(rows.length);                                   // and no two generations share a line
    for (const f of tree.families.values()) {
      const ps = f.partners.filter((p) => gen.has(p));
      expect(new Set(ps.map((p) => gen.get(p))).size).toBeLessThanOrEqual(1);       // partners share a generation
      for (const c of f.children) if (ps.length) expect(gen.get(c.personId)!).toBeGreaterThan(gen.get(ps[0])!);
    }
  });
test('a married-in spouse sits on their partner’s line', () => {
  const t = makeTree({ a: { partners: ['Gran', 'Gramps'], children: ['Dad'] }, b: { partners: ['Dad', 'Mum'], children: ['Kid'] } });
  const g = generations(t);
  expect([g.get('Gran'), g.get('Gramps'), g.get('Dad'), g.get('Mum'), g.get('Kid')]).toEqual([0, 0, 1, 1, 2]);
});
test('cousins share a generation even when one parent married into a family with deeper known ancestry', () => {
  const t = makeTree({
    deep1: { partners: ['Gx', 'Gy'], children: ['Bakhsh'] },
    deep2: { partners: ['Bakhsh'], children: ['Dilawar'] },
    deep3: { partners: ['Dilawar', 'Shareefan'], children: ['Abdul'] },
    root: { partners: ['Tufail', 'Anwar'], children: ['Rashida', 'Qamar'] },
    q: { partners: ['Abdul', 'Qamar'], children: ['Haris'] },
    r: { partners: ['Rashida', 'Badr'], children: ['Humaira'] },
  });
  const g = generations(t);
  expect(g.get('Humaira')).toBe(g.get('Haris'));
  expect(g.get('Rashida')).toBe(g.get('Qamar'));
  expect(g.get('Tufail')).toBe(g.get('Rashida')! - 1);   // ancestors with nobody above them sit just over their children
});
