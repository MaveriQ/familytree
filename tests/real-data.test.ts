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
import { applyPendingImport, reviewImport, uploadImport } from '@/server/dal/imports';
import { applyImport, buildReview, idAllocator } from '@/import/review';
import { allSuggested, birthDates } from './fixtures/stored';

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

describe.skipIf(!present)('importing the second real file into the combined one', () => {
  const imp = expected?.importSecond;
  const fileOf = (n: string) => readFileSync(path.join(dir, n));
  const storedOf = (n: string) => toStored(parseGedcom(fileOf(n).toString('utf8'))).stored;

  test('six people are asked about, with nothing chosen; guessing them all as new would give 62', async () => {
    const existing = storedOf(imp.first), incoming = storedOf(imp.second);
    const r = buildReview(existing, incoming, []);
    expect(r.questions.map((q) => q.likely).sort()).toEqual(imp.asks);
    expect(r.questions.every((q) => q.answer === null)).toBe(true);
    expect(() => applyImport(existing, incoming, { matches: {}, details: {}, markMarried: [] }, idAllocator(existing, incoming))).toThrow(/answer/i);
    const allNew = Object.fromEntries(r.questions.map((q) => [q.incomingId, 'new']));
    const after = applyImport(existing, incoming, allSuggested(buildReview(existing, incoming, [], allNew), allNew), idAllocator(existing, incoming));
    expect(after.people.length).toBe(62);
  });

  test('confirming the six gives the expected counts, and a second import changes nothing', async () => {
    const d = await seededText(fileOf(imp.first).toString('utf8'));
    const id = await uploadImport(d, owner, imp.second, fileOf(imp.second));
    const { review: first } = await reviewImport(d, owner, id, {});
    expect(first.questions).toHaveLength(imp.asks.length);
    const matches = imp.confirm as Record<string, string>;
    const { review, based } = await reviewImport(d, owner, id, matches);
    expect(review.questions.every((q) => q.answer !== null)).toBe(true);
    expect(review.problems).toEqual([]);
    const res = await applyPendingImport(d, owner, id, allSuggested(review, matches), based);
    expect(res).toMatchObject({ actionId: expect.any(Number) });
    const stored = await loadStored(d);
    const t = storedToTree(stored);
    expect({ people: t.people.size, families: t.families.size, birthDates: birthDates(stored) }).toEqual(imp.after);
    // Counts alone missed a loss of name parts: every part the file gave (given name, surname prefix ...) must be in the tree.
    type N = { tag: string; value?: string; children: N[] };
    const parts = (s: typeof stored, tag: string) => new Set(s.people.flatMap((p) => p.units.filter((u) => u.node.tag === 'NAME').flatMap((u) => (u.node.children as N[]).filter((c) => c.tag === tag).map((c) => c.value))));
    const source = storedOf(imp.second);
    for (const tag of ['GIVN', 'SURN', 'SPFX', 'NICK', 'NPFX', 'NSFX']) for (const v of parts(source, tag)) expect(parts(stored, tag).has(v)).toBe(true);
    expect(parts(source, 'GIVN').size).toBeGreaterThan(0);
    // ...and each part is on the right person, not just somewhere in the tree.
    const target = new Map<string, string>([...review.autoMatches.map((m) => [m.incomingId, m.existingId] as const), ...Object.entries(matches)]);
    const nameParts = (p: { units: { node: N }[] }) => p.units.filter((u) => u.node.tag === 'NAME').flatMap((u) => u.node.children.map((c) => `${c.tag}=${c.value}`));
    for (const person of source.people) {
      const mine = stored.people.find((x) => x.id === target.get(person.id));
      expect(mine, 'every person in the file has a counterpart').toBeDefined();
      const have = nameParts(mine!);
      for (const part of nameParts(person)) expect(have).toContain(part);
    }
    const again = await uploadImport(d, owner, imp.second, fileOf(imp.second));
    expect((await reviewImport(d, owner, again, {})).review.nothingNew).toBe(true);
  });
});
