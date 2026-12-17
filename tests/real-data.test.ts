import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { parseGedcom } from '@/gedcom/parse';
import { coupleLabel } from '@/domain/kinship';
import { relationToMe } from '@/domain/relation';
import { toTree } from '@/gedcom/to-tree';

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
