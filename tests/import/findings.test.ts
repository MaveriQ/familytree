import { describe, expect, test } from 'vitest';
import { storedToTree } from '@/gedcom/derive';
import type { Node, StoredTree } from '@/gedcom/node';
import { parseGedcom } from '@/gedcom/parse';
import { toStored } from '@/gedcom/store';
import { writeGedcom } from '@/gedcom/write';
import { buildReview } from '@/import/review';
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
