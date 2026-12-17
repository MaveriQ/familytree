import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { parseGedcom } from '@/gedcom/parse';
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
