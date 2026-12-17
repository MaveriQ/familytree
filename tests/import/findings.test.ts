import { describe, expect, test } from 'vitest';
import { storedToTree } from '@/gedcom/derive';
import type { Node, StoredTree } from '@/gedcom/node';
import { parseGedcom } from '@/gedcom/parse';
import { toStored } from '@/gedcom/store';
import { writeGedcom } from '@/gedcom/write';
import { applyImport, buildReview, idAllocator } from '@/import/review';
import { accessFor } from '@/server/access';
import { storedFor } from '@/server/redact';
import { file551, file70 } from '../fixtures/gedcom-text';
import { applyAll, answersFor } from '../fixtures/stored';

const store = (text: string) => toStored(parseGedcom(text)).stored;
const nodes = (s: StoredTree) => s.people.flatMap((p) => p.units.map((u) => u.node));
const all = (ns: Node[]): Node[] => ns.flatMap((n) => [n, ...all(n.children)]);
const family = (kid: string[]) => ['0 @I1@ INDI', '1 NAME Dad Test', '1 SEX M', '1 FAMS @F1@', '0 @I2@ INDI', '1 NAME Mum Test', '1 SEX F', '1 FAMS @F1@',
  '0 @I3@ INDI', '1 NAME Kid Test', '1 SEX M', ...kid, '0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I2@', '1 CHIL @I3@'];

describe('names keep their parts', () => {
  const existing = store(file551('0 @I1@ INDI', '1 NAME Amy Test', '1 SEX F'));
  const incoming = store(file551('0 @I1@ INDI', '1 NAME Amy /Test/', '2 GIVN Amy', '2 SPFX de', '1 SEX F'));
  test('a name spelled with different delimiters still brings its parts', () => {
    const after = applyAll(existing, incoming);
    const names = nodes(after).filter((n) => n.tag === 'NAME');
    expect(names).toHaveLength(1);
    expect(names[0].value).toBe('Amy Test');                                   // the tree's own spelling stays
    expect(names[0].children.map((c) => [c.tag, c.value])).toEqual([['GIVN', 'Amy'], ['SPFX', 'de']]);
  });
  test('and once accepted, the same file has nothing new', () => {
    expect(buildReview(applyAll(existing, incoming), incoming, []).nothingNew).toBe(true);
  });
  test('a part that disagrees is a conflict, not a silent loss', () => {
    const other = store(file551('0 @I1@ INDI', '1 NAME Amy /Test/', '2 GIVN Amelia', '1 SEX F'));
    const withGivn = applyAll(existing, incoming);
    const r = buildReview(withGivn, other, []);
    expect(r.details.find((d) => d.label === 'Name')?.kind).toBe('conflict');
  });
});

describe('parent links', () => {
  test('a new note on the link never erases a stated adoption', () => {
    const existing = store(file551(...family(['1 FAMC @F1@', '2 PEDI adopted'])));
    const incoming = store(file551(...family(['1 FAMC @F1@', '2 NOTE hello'])));
    const link = applyAll(existing, incoming).families[0].children[0];
    expect(link.link).toBe('adopted');
    expect(JSON.stringify(link.onPerson)).toContain('hello');
  });
  test('adding the relationship keeps an existing note', () => {
    const existing = store(file551(...family(['1 FAMC @F1@', '2 NOTE hello'])));
    const incoming = store(file551(...family(['1 FAMC @F1@', '2 PEDI adopted'])));
    const link = applyAll(existing, incoming).families[0].children[0];
    expect(link.link).toBe('adopted');
    expect(JSON.stringify(link.onPerson)).toContain('hello');
  });
});

test('two accepted dates are both kept', () => {
  const existing = store(file551('0 @I1@ INDI', '1 NAME Amy Test', '1 SEX F', '1 BIRT'));
  const incoming = store(file551('0 @I1@ INDI', '1 NAME Amy Test', '1 SEX F', '1 BIRT', '2 DATE 1900', '1 BIRT', '2 DATE 1901'));
  const dates = all(nodes(applyAll(existing, incoming))).filter((n) => n.tag === 'DATE').map((n) => n.value).sort();
  expect(dates).toEqual(['1900', '1901']);
});

describe('a tree with notes and no people', () => {
  const s = store(file70('0 @N1@ SNOTE private text', '0 @S1@ SOUR', '1 TITL secret source', '0 _CUSTOM private'));
  test('a view-only member gets none of it', () => {
    const out = storedFor(accessFor({ id: 'v', name: 'V', role: 'viewer' }, storedToTree(s)), s, 'leave-out');
    expect(out.records).toEqual([]);
    for (const v of ['7.0', '5.5.1'] as const) expect(writeGedcom(out, v).text).not.toMatch(/private|secret/);
  });
  test('even when everything is asked for', () => {
    const out = storedFor(accessFor({ id: 'v', name: 'V', role: 'viewer' }, storedToTree(s)), s, 'include');
    expect(out.records).toEqual([]);
  });
  test('the owner asking for everything still gets it', () => {
    expect(storedFor(accessFor({ id: 'o', name: 'O', role: 'owner' }, storedToTree(s)), s, 'include')).toEqual(s);
  });
});

test('consecutive @ signs in a later line of a note survive, in both versions', () => {
  const text = file70('0 @N1@ SNOTE first', '1 CONT @@@user', '1 CONT @@@@x');
  const note = (t: string) => parseGedcom(t).records.find((r) => r.tag === 'SNOTE' || r.tag === 'NOTE')!.value;
  expect(note(writeGedcom(store(text), '7.0').text)).toBe(note(text));
  const old = writeGedcom(store(text), '5.5.1').text;
  expect(note(old)).toBe(note(text));                                  // the same words after conversion and re-reading
  expect(note(writeGedcom(store(old), '7.0').text)).toBe(note(text));  // and back again
});

test('a different spelling confirmed as the same person: choices are tied to who they were made about', () => {
  const a = store(file551('0 @I1@ INDI', '1 NAME Amy Test', '1 SEX F'));
  const b = store(file551('0 @I1@ INDI', '1 NAME Amy Test', '1 SEX F', '0 @I2@ INDI', '1 NAME Amy Test', '1 SEX F'));
  const inc = store(file551('0 @I9@ INDI', '1 NAME Amy Test', '1 SEX F', '1 DEAT Y'));
  const m = answersFor(b, inc);
  const one = buildReview(b, inc, [], { I9: 'I1' }).details.find((d) => d.kind === 'death')!;
  const two = buildReview(b, inc, [], { I9: 'I2' }).details.find((d) => d.kind === 'death')!;
  expect(one.target).not.toBe(two.target);
  expect(m).toBeDefined();
  void a;
});

describe('second review: names, links, and who an answer was given about', () => {
  const withParts = store(file551('0 @I1@ INDI', '1 NAME Amy Test', '2 GIVN Amy', '2 SPFX de', '2 NICK old', '1 SEX F'));
  const other = store(file551('0 @I1@ INDI', '1 NAME Amy /Test/', '2 GIVN Amelia', '1 SEX F'));
  const decide = (e: StoredTree, i: StoredTree, pick: (k: string, d: { kind: string }) => string | undefined) => {
    const m = answersFor(e, i);
    const r = buildReview(e, i, [], m);
    return { r, run: () => applyImport(e, i, { matches: m, details: Object.fromEntries(r.details.map((d) => [d.key, (pick(d.key, d) ?? d.suggested ?? 'skip') as never])), markMarried: [] }, idAllocator(e, i)) };
  };

  test('a conflicting name part has no default answer, and shows the parts', () => {
    const d = buildReview(withParts, other, []).details.find((x) => x.label === 'Name')!;
    expect(d.suggested).toBeNull();
    expect(d.existing).toMatch(/given name Amy/);
    expect(d.existing).toMatch(/nickname old/);
    expect(d.incoming).toMatch(/given name Amelia/);
  });
  test('replacing a conflicting part changes only that part', () => {
    const after = decide(withParts, other, () => 'replace').run();
    const name = nodes(after).find((n) => n.tag === 'NAME')!;
    expect(name.children.map((c) => [c.tag, c.value])).toEqual([['GIVN', 'Amelia'], ['SPFX', 'de'], ['NICK', 'old']]);
    expect(nodes(after).filter((n) => n.tag === 'NAME')).toHaveLength(1);
  });
  test('keeping both adds the whole name as another name', () => {
    const after = decide(withParts, other, () => 'both').run();
    expect(nodes(after).filter((n) => n.tag === 'NAME')).toHaveLength(2);
  });

  const link = (note: string, pedi: string) => store(file551(...family(['1 FAMC @F1@', ...(pedi ? [`2 PEDI ${pedi}`] : []), ...(note ? [`2 NOTE ${note}`] : [])])));
  test('importing a link whose details the tree already holds is not a change', () => {
    const tree = applyAll(link('hello', ''), link('', 'adopted'));            // adopted + note
    expect(buildReview(tree, link('', 'adopted'), []).details.filter((d) => d.ownerKind === 'link')).toEqual([]);
    expect(buildReview(tree, link('hello', ''), []).details.filter((d) => d.ownerKind === 'link')).toEqual([]);
  });
  test('either order, and a second pass, keeps both note and relationship', () => {
    for (const [a, b] of [[link('hello', ''), link('', 'adopted')], [link('', 'adopted'), link('hello', '')]]) {
      const once = applyAll(a, b), twice = applyAll(once, b);
      for (const t of [once, twice]) {
        const c = t.families[0].children[0];
        expect([c.link, JSON.stringify(c.onPerson).includes('hello')]).toEqual(['adopted', true]);
      }
    }
  });
  test('replacing a stated relationship keeps the notes', () => {
    const e = link('hello', 'adopted'), i = link('', 'foster');
    const r = buildReview(e, i, [], {});
    const after = applyImport(e, i, { matches: {}, details: Object.fromEntries(r.details.map((d) => [d.key, 'replace' as const])), markMarried: [] }, idAllocator(e, i));
    const c = after.families[0].children[0];
    expect([c.link, JSON.stringify(c.onPerson).includes('hello')]).toEqual(['foster', true]);
  });

  describe('a death answer belongs to the person it was reviewed for', () => {
    const twins = store(file551('0 @I1@ INDI', '1 NAME Amy Test', '1 SEX F', '0 @I2@ INDI', '1 NAME Amy Test', '1 SEX F'));
    const inc = store(file551('0 @I9@ INDI', '1 NAME Amy Test', '1 SEX F', '1 DEAT Y'));
    const forA = buildReview(twins, inc, [], { I9: 'I1' }).details.find((x) => x.kind === 'death')!;
    test('the key names the person', () => {
      expect(forA.key).not.toBe(buildReview(twins, inc, [], { I9: 'I2' }).details.find((x) => x.kind === 'death')!.key);
    });
    test('an answer for A submitted with B is refused, and B stays private', () => {
      expect(() => applyImport(twins, inc, { matches: { I9: 'I2' }, details: { [forA.key]: 'add' }, markMarried: [] }, idAllocator(twins, inc))).toThrow();
    });
    test('an answer for something that is not in the review is refused', () => {
      const r = buildReview(twins, inc, [], { I9: 'I2' });
      const ok = Object.fromEntries(r.details.map((d) => [d.key, 'skip' as const]));
      expect(() => applyImport(twins, inc, { matches: { I9: 'I2' }, details: { ...ok, [forA.key]: 'add' }, markMarried: [] }, idAllocator(twins, inc))).toThrow(/not part of this review|no longer/i);
    });
    test('A, then B, then A again gives the same key as the first time', () => {
      expect(buildReview(twins, inc, [], { I9: 'I1' }).details.find((x) => x.kind === 'death')!.key).toBe(forA.key);
    });
  });
});

test('a marriage tick belongs to the couple as matched, and no longer counts when a partner changes', () => {
  const tree = store(file551('0 @I1@ INDI', '1 NAME Adam Aziz', '1 SEX M', '0 @I2@ INDI', '1 NAME Quinn Alpha', '1 SEX F', '0 @I3@ INDI', '1 NAME Quinn Beta', '1 SEX F'));
  const inc = store(file551('0 @I7@ INDI', '1 NAME Adam Aziz', '1 SEX M', '1 FAMS @F1@', '0 @I8@ INDI', '1 NAME Quinn', '1 SEX F', '1 FAMS @F1@', '0 @F1@ FAM', '1 HUSB @I7@', '1 WIFE @I8@'));
  const a = buildReview(tree, inc, [], { I7: 'I1', I8: 'I2' }), b = buildReview(tree, inc, [], { I7: 'I1', I8: 'I3' });
  expect(a.unmarried[0].key).not.toBe(b.unmarried[0].key);
  const ok = (r: typeof a, m: Record<string, string>, married: string[]) => () =>
    applyImport(tree, inc, { matches: m, details: Object.fromEntries(r.details.map((d) => [d.key, 'skip' as const])), markMarried: married }, idAllocator(tree, inc));
  expect(ok(a, { I7: 'I1', I8: 'I2' }, [a.unmarried[0].key])).not.toThrow();
  expect(ok(b, { I7: 'I1', I8: 'I3' }, [a.unmarried[0].key])).toThrow(/couple/);      // ticked for Alpha, submitted for Beta
});
