import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { treeChecks } from '@/domain/checks';
import { storedToTree } from '@/gedcom/derive';
import { parseGedcom } from '@/gedcom/parse';
import { toStored } from '@/gedcom/store';
import { makeTree } from '../fixtures/families';
import { file551 } from '../fixtures/gedcom-text';

const stored = (name: string) => toStored(parseGedcom(readFileSync(`tests/fixtures/${name}`, 'utf8')));

test('everything is kept, and pointers become ids', () => {
  const { stored: s, problems } = stored('rich-551.ged');
  expect(problems).toEqual([]);
  expect([s.people.length, s.families.length, s.records.map((r) => r.tag)]).toEqual([6, 2, ['NOTE', 'SOUR', 'REPO', 'OBJE', 'SUBM']]);
  const units = s.people[0].units.map((u) => u.node.tag);
  expect(units).toEqual(expect.arrayContaining(['NAME', 'BIRT', 'OCCU', 'NOTE', 'SOUR', '_MILT', 'ASSO', 'RIN', 'AFN', 'CHAN']));
  expect(units.filter((t) => t === 'NAME')).toHaveLength(2);
  expect(JSON.stringify(s)).not.toMatch(/@[A-Z]+\d+@/);
  const cite = s.people[0].units.find((u) => u.node.tag === 'SOUR')!.node;
  expect(cite.ref).toBe('S1');
  expect(s.header.map((u) => u.node.tag).sort()).toEqual(['COPR', 'LANG', 'SUBM']);
});
test('link details are kept beside the link', () => {
  const { stored: s } = stored('rich-551.ged');
  const child = s.families.flatMap((f) => f.children).find((c) => c.link === 'adopted')!;
  expect(child.onPerson.map((n) => n.tag)).toEqual(['_NOTE']);
  const other = stored('rich-70.ged').stored.families.flatMap((f) => f.children).find((c) => c.pedi?.value === 'OTHER')!;
  expect([other.link, other.pedi!.children.map((n) => [n.tag, n.value])]).toEqual(['not-stated', [['PHRASE', 'stepchild by choice']]]);
});
test('records nothing points to are kept, and a dangling pointer is marked', () => {
  const { stored: s } = toStored(parseGedcom(file551('0 @I1@ INDI', '1 BIRT', '2 SOUR @S9@', '0 @N5@ NOTE alone')));
  expect(s.records.map((r) => r.id)).toEqual(['N5']);
  expect(s.people[0].units[0].node.children[0]).toMatchObject({ dangling: true, value: '@S9@' });
});
test('a third partner is kept as well as reported', () => {
  const { stored: s, problems } = toStored(parseGedcom(file551(
    '0 @I1@ INDI', '1 FAMS @F1@', '0 @I2@ INDI', '1 FAMS @F1@', '0 @I3@ INDI', '1 FAMS @F1@',
    '0 @F1@ FAM', '1 WIFE @I2@', '1 HUSB @I1@', '1 HUSB @I3@')));
  expect(s.families[0].partners.map((p) => p.personId)).toEqual(['I1', 'I3']);
  expect(s.families[0].units.filter((u) => u.node.ref === 'I2')).toHaveLength(1);
  expect(problems).toHaveLength(1);
});
test('a citation of a missing source is kept as written and reported', () => {
  const { stored: s, problems } = toStored(parseGedcom(file551('0 @I1@ INDI', '1 BIRT', '2 SOUR @S9@')));
  expect(s.people[0].units[0].node.children[0]).toMatchObject({ tag: 'SOUR', value: '@S9@' });
  expect(problems).toHaveLength(1);
});
test('7.0 statements: living, not married, other sex', () => {
  const t = storedToTree(stored('rich-70.ged').stored);
  expect([...t.people.values()].map((p) => p.living)).toContain('living');
  expect([...t.families.values()].map((f) => f.coupleStatus)).toContain('not-married');
  expect([...t.people.values()].map((p) => p.sex)).toContain('other');
  expect(stored('rich-70.ged').stored.schema.map((s) => s.tag)).toEqual(['_MILT', '_HOBBY']);
});
test('@@ in the middle of a 5.5.1 value', () => {
  expect(parseGedcom(['0 HEAD', '1 GEDC', '2 VERS 5.5.1', '0 @N1@ NOTE mail a@@b.org', '0 TRLR'].join('\n')).records[1].value).toBe('mail a@b.org');
  expect(parseGedcom(['0 HEAD', '1 GEDC', '2 VERS 7.0', '0 @N1@ SNOTE mail a@@b.org', '0 TRLR'].join('\n')).records[1].value).toBe('mail a@@b.org');
});
test('the same couple twice is something to check', () => {
  const t = makeTree({ a: { partners: ['Ben', 'Amy'], children: ['Dan'] }, b: { partners: ['Ben', 'Amy'], children: ['Fay'] } });
  expect(treeChecks(t).map((c) => c.familyId)).toEqual(['b']);
});
