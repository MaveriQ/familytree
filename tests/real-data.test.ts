import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { parseGedcom } from '@/gedcom/parse';
import { coupleLabel } from '@/domain/kinship';
import { relationToMe } from '@/domain/relation';
import { toTree } from '@/gedcom/to-tree';
import { focusMembers } from '@/layout/focus-members';
import { layoutFocus } from '@/layout/focus';
import { layoutWhole } from '@/layout/whole';
import { toStored } from '@/gedcom/store';
import { writeGedcom } from '@/gedcom/write';
import { expectedFrom, layoutProblems } from './layout-checks';
import { sameMeaning } from './gedcom-meaning';
import { seededText, owner } from './db/helpers';
import { exportFor } from '@/server/dal/export';
import { loadStored } from '@/server/dal/tree';
import { storedToTree } from '@/gedcom/derive';
import { toData } from '@/domain/tree';

const dir = process.env.FAMILY_DATA_DIR ?? '../data';
const expectedPath = path.join(dir, 'expected.json');
const present = existsSync(expectedPath);
const expected = present ? JSON.parse(readFileSync(expectedPath, 'utf8')) : null;
const load = (name: string) => toTree(parseGedcom(readFileSync(path.join(dir, name), 'utf8')));

describe.skipIf(!present)('the real files', () => {
  test.each(Object.keys(expected?.files ?? {}))('file %s has the expected counts and no problems', (name) => {
    const { tree, problems } = load(name);
    expect({ people: tree.people.size, families: tree.families.size }).toEqual(expected.files[name]);
    expect(problems).toEqual([]);
  });
});

describe.skipIf(!present)('couple labels in the real combined file', () => {
  test.each((expected?.coupleLabels ?? []) as { a: string; b: string; label: string | null }[])('couple $a and $b', ({ a, b, label }) => {
    const { tree } = load('family-tree-combined.ged');
    expect(coupleLabel(tree, a, b)).toBe(label);
  });
});

describe.skipIf(!present)('relationship to me in the real combined file', () => {
  test.each((expected?.relationsToMe ?? []) as { me: string; other: string; text: string }[])('$me sees $other', ({ me, other, text }) => {
    const { tree } = load('family-tree-combined.ged');
    expect(relationToMe(tree, me, other)).toBe(text);
  });
});

describe.skipIf(!present)('the around-a-person layout for everyone in the combined file', () => {
  test('every person gets a correct layout', () => {
    const { tree } = load('family-tree-combined.ged');
    const failures: string[] = [];
    for (const id of tree.people.keys()) {
      const m = focusMembers(tree, id, new Set());
      const found = layoutProblems(layoutFocus(tree, id, new Set()), expectedFrom(tree, [...m.rows.keys()], m.folds));
      if (found.length) failures.push(`${id}: ${found.join('; ')}`);
    }
    expect(failures).toEqual([]);
  });
});

describe.skipIf(!present)('the whole-tree layout of the combined file', () => {
  test('every rule holds and the counts match', async () => {
    const { tree } = load('family-tree-combined.ged');
    const layout = await layoutWhole(tree);
    expect(layoutProblems(layout, expectedFrom(tree, [...tree.people.keys()], []))).toEqual([]);
    expect({
      people: new Set(layout.boxes.map((b) => b.personId)).size,
      junctions: layout.junctions.length,
      couples: layout.lines.filter((l) => l.kind === 'couple').length,
      children: layout.lines.filter((l) => l.kind === 'child').length,
    }).toEqual(expected.whole);
  }, 20000);
});

describe.skipIf(!present)('the real files, written back', () => {
  test.each((expected?.roundTrip ?? []) as string[])('file %s comes back with the same meaning in its own version', (name) => {
    const text = readFileSync(path.join(dir, name), 'utf8');
    const file = parseGedcom(text);
    const out = writeGedcom(toStored(file).stored, file.version.startsWith('7') ? '7.0' : '5.5.1').text;
    expect(sameMeaning(text, out)).toEqual([]);
  });
});

describe.skipIf(!present)('the real combined file through the database', () => {
  test('saved, loaded and exported it still says the same, and survives a second trip', async () => {
    const text = readFileSync(path.join(dir, 'family-tree-combined.ged'), 'utf8');
    const d = await seededText(text);
    const t = storedToTree(await loadStored(d));
    expect([t.people.size, t.families.size]).toEqual([56, 15]);
    const own = parseGedcom(text).version.startsWith('7') ? '7.0' : '5.5.1';
    expect(sameMeaning(text, (await exportFor(d, owner, own, 'include')).text)).toEqual([]);
    const out = await exportFor(d, owner, '7.0', 'include');
    const again = await seededText(out.text);
    expect(toData(storedToTree(await loadStored(again)))).toEqual(toData(t));
  });
});
