import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { personOf } from '@/gedcom/derive';
import { toStored } from '@/gedcom/store';
import { parseGedcom } from '@/gedcom/parse';
import { toTree } from '@/gedcom/to-tree';

const file = (...l: string[]) => ['0 HEAD', '1 GEDC', '2 VERS 5.5.1', ...l, '0 TRLR'].join('\n');
const build = (...l: string[]) => toTree(parseGedcom(file(...l)));
const person = (...l: string[]) => build('0 @I1@ INDI', ...l).tree.people.get('I1')!;

describe('people', () => {
  test('names', () => {
    expect(person('1 NAME Omar /Aziz/').name).toBe('Omar Aziz');
    expect(person('1 NAME Omar Aziz //').name).toBe('Omar Aziz');
    expect(person('1 NAME Ben Carter').name).toBe('Ben Carter');
    const p = person('1 NAME Omar /Aziz/', '1 NAME Omi /Aziz/', '1 NAME Omar /Khan/');
    expect([p.name, p.otherNames]).toEqual(['Omar Aziz', ['Omi Aziz', 'Omar Khan']]);
  });
  test('missing or empty name is Unknown', () => {
    expect(person('1 SEX M').name).toBe('Unknown');
    expect(person('1 NAME').name).toBe('Unknown');
    expect(person('1 NAME //').name).toBe('Unknown');
  });
  test.each([['M', 'male'], ['F', 'female'], ['X', 'other'], ['U', 'unknown'], [null, 'unknown']])('sex %s', (code, sex) => {
    expect(person('1 NAME A', ...(code ? [`1 SEX ${code}`] : [])).sex).toBe(sex);
  });
  test.each([['Father of Sam Carter', true], ['MOTHER OF Sam Carter', true], ['mother of x', true], ['Fatherly Man', false], ['Omar', false]])(
    'placeholder %s', (name, expected) => expect(person(`1 NAME ${name}`).placeholder).toBe(expected));
  test('a named person uses normal styling even if imported as a placeholder', () => {
    const { stored } = toStored(parseGedcom(file('0 @I1@ INDI', '1 NAME Father of Sam Carter', '1 SEX M')));
    const record = stored.people[0];
    expect(personOf(record)).toMatchObject({ placeholder: true, sex: 'male' });
    record.units.find(({ node }) => node.tag === 'NAME')!.node.value = 'Ben Carter';
    expect(personOf(record)).toMatchObject({ name: 'Ben Carter', placeholder: false, sex: 'male' });
  });
  test.each([
    [['1 DEAT Y'], 'deceased'], [['1 DEAT', '2 DATE 1990'], 'deceased'], [['1 DEAT', '2 PLAC Lahore'], 'deceased'],
    [['1 BURI'], 'deceased'], [['1 CREM'], 'deceased'], [['1 DEAT'], 'not-sure'], [[], 'not-sure'],
    [['1 NO DEAT'], 'living'], [['1 NO DEAT', '1 BURI'], 'deceased'],
  ])('living status from %j', (lines, living) => expect(person('1 NAME A', ...lines).living).toBe(living));
});

describe('families', () => {
  const parent = (pedi: string | null) => build(
    '0 @I1@ INDI', '1 NAME P', '1 FAMS @F1@', '0 @I2@ INDI', '1 NAME K', '1 FAMC @F1@', ...(pedi ? [`2 PEDI ${pedi}`] : []),
    '0 @F1@ FAM', '1 HUSB @I1@', '1 CHIL @I2@');
  test.each([['birth', 'birth'], ['Adopted', 'adopted'], ['FOSTER', 'foster'], ['sealing', 'not-stated'], [null, 'not-stated']])(
    'parent link %s', (pedi, link) => {
      const r = parent(pedi);
      expect(r.tree.families.get('F1')!.children).toEqual([{ personId: 'I2', link }]);
      expect(r.problems).toEqual([]);
    });
  test('partners are husband then wife; a third is dropped and reported', () => {
    const r = build('0 @I1@ INDI', '1 FAMS @F1@', '0 @I2@ INDI', '1 FAMS @F1@', '0 @I3@ INDI', '1 FAMS @F1@',
      '0 @F1@ FAM', '1 WIFE @I2@', '1 HUSB @I1@', '1 HUSB @I3@');
    expect(r.tree.families.get('F1')!.partners).toEqual(['I1', 'I3']);
    expect(r.problems).toHaveLength(1);
  });
  test.each([[['1 MARR Y'], 'married'], [['1 MARR', '2 DATE 1970'], 'married'], [['1 MARR'], 'not-stated'], [[], 'not-stated']])(
    'marriage %j', (lines, status) => {
      const r = build('0 @I1@ INDI', '1 FAMS @F1@', '0 @I2@ INDI', '1 FAMS @F1@', '0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I2@', ...lines);
      expect(r.tree.families.get('F1')!.coupleStatus).toBe(status);
    });
  test('a child link written only on the person is used and reported', () => {
    const r = build('0 @I1@ INDI', '1 FAMS @F1@', '0 @I2@ INDI', '1 FAMC @F1@', '0 @F1@ FAM', '1 HUSB @I1@');
    expect(r.tree.families.get('F1')!.children.map(c => c.personId)).toEqual(['I2']);
    expect(r.problems).toHaveLength(1);
    expect(r.problems[0].personId).toBe('I2');
  });
  test('a child link written only on the family is used and reported', () => {
    const r = build('0 @I1@ INDI', '1 FAMS @F1@', '0 @I2@ INDI', '0 @F1@ FAM', '1 HUSB @I1@', '1 CHIL @I2@');
    expect(r.tree.families.get('F1')!.children.map(c => c.personId)).toEqual(['I2']);
    expect(r.problems).toHaveLength(1);
  });
  test('a partner link written on only one side is used and reported', () => {
    const r = build('0 @I1@ INDI', '1 FAMS @F1@', '0 @I2@ INDI', '0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I2@');
    expect(r.tree.families.get('F1')!.partners).toEqual(['I1', 'I2']);
    expect(r.problems).toHaveLength(1);
    const r2 = build('0 @I1@ INDI', '1 FAMS @F1@', '0 @I2@ INDI', '1 FAMS @F1@', '0 @F1@ FAM', '1 HUSB @I1@');
    expect(r2.tree.families.get('F1')!.partners).toEqual(['I1', 'I2']);
    expect(r2.problems).toHaveLength(1);
  });
  test('a pointer to a missing record is ignored and reported; @VOID@ is ignored silently', () => {
    const r = build('0 @I1@ INDI', '1 FAMS @F1@', '1 FAMC @F9@', '0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I7@', '1 CHIL @I8@');
    expect(r.tree.families.get('F1')).toMatchObject({ partners: ['I1'], children: [] });
    expect(r.problems).toHaveLength(3);
    const v = build('0 @I1@ INDI', '1 FAMS @F1@', '1 FAMC @VOID@', '0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @VOID@', '1 CHIL @VOID@');
    expect(v.problems).toEqual([]);
    expect(v.tree.families.get('F1')).toMatchObject({ partners: ['I1'], children: [] });
  });
  test.each(['2 PEDI birth', '2 PEDI sealing'])('several birth families, or several unstated ones, are kept and reported (%s)', (pedi) => {
    const r = build('0 @I1@ INDI', '1 FAMS @F1@', '0 @I2@ INDI', '1 FAMS @F2@', '0 @I3@ INDI', '1 FAMC @F1@', pedi, '1 FAMC @F2@', pedi,
      '0 @F1@ FAM', '1 HUSB @I1@', '1 CHIL @I3@', '0 @F2@ FAM', '1 HUSB @I2@', '1 CHIL @I3@');
    expect(r.tree.families.size).toBe(2);
    expect(r.problems.map(p => p.personId)).toEqual(['I3']);
  });
  test('one birth family and one unstated one is fine', () => {
    const r = build('0 @I1@ INDI', '1 FAMS @F1@', '0 @I2@ INDI', '1 FAMS @F2@', '0 @I3@ INDI', '1 FAMC @F1@', '2 PEDI birth', '1 FAMC @F2@',
      '0 @F1@ FAM', '1 HUSB @I1@', '1 CHIL @I3@', '0 @F2@ FAM', '1 HUSB @I2@', '1 CHIL @I3@');
    expect(r.problems).toEqual([]);
  });
});

const loopFile = () => build(
  '0 @A@ INDI', '1 NAME A', '1 FAMC @F1@', '1 FAMS @F2@',
  '0 @B@ INDI', '1 NAME B', '1 FAMC @F2@', '1 FAMS @F1@',
  '0 @F1@ FAM', '1 HUSB @B@', '1 CHIL @A@',
  '0 @F2@ FAM', '1 HUSB @A@', '1 CHIL @B@');

test('sample file', () => {
  const { tree, problems } = toTree(parseGedcom(readFileSync('tests/fixtures/sample.ged', 'utf8')));
  expect([tree.people.size, tree.families.size, problems]).toEqual([17, 4, []]);
  expect([...tree.families.values()].map(f => f.coupleStatus)).toEqual(['married', 'married', 'not-stated', 'married']);
  expect(tree.people.get('I6')!.name).toBe('یوسف خان');
  expect(tree.people.get('I1')!.living).toBe('deceased');
});
test('own ancestor is reported, not fatal', () => {
  // A is a child of F1, whose partner is B. B is a child of F2, whose partner is A.
  const { tree, problems } = loopFile();
  expect(tree.people.size).toBe(2);
  expect(problems.map(p => p.personId).sort()).toEqual(['A', 'B']);
});

test('a later DEAT or MARR record counts too', () => {
  expect(person('1 NAME A', '1 DEAT', '1 DEAT Y').living).toBe('deceased');
  const r = build('0 @I1@ INDI', '1 FAMS @F1@', '0 @I2@ INDI', '1 FAMS @F1@', '0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I2@', '1 MARR', '1 MARR', '2 DATE 1984');
  expect(r.tree.families.get('F1')!.coupleStatus).toBe('married');
});
