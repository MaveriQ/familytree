import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { storedToTree } from '@/gedcom/derive';
import type { Dialect } from '@/gedcom/node';
import { parseGedcom } from '@/gedcom/parse';
import { toStored } from '@/gedcom/store';
import { writeGedcom } from '@/gedcom/write';
import { file551 } from '../fixtures/gedcom-text';
import { sameMeaning } from '../gedcom-meaning';

const conv = (text: string, to: Dialect) => writeGedcom(toStored(parseGedcom(text)).stored, to);

test('5.5.1 to 7.0 and back keeps the meaning of everything 5.5.1 can say', () => {
  const t = readFileSync('tests/fixtures/rich-551.ged', 'utf8');
  const there = conv(t, '7.0');
  expect(parseGedcom(there.text).version).toBe('7.0');
  expect(there.text).toMatch(/\n1 SNOTE @N1@/);
  expect(there.text).toMatch(/\n2 ROLE OTHER\n3 PHRASE godfather/);
  expect(there.notes.map((n) => n.what)).toEqual(expect.arrayContaining([expect.stringMatching(/RIN|AFN/)]));
  expect(sameMeaning(t, conv(there.text, '5.5.1').text, { renamed: { RIN: '_RIN', AFN: '_AFN' } })).toEqual([]);
});
test.each([
  ['2 DATE INT 1930 (about the war)', '7.0', '2 DATE 1930\n3 PHRASE about the war'],
  ['2 DATE (when young)', '7.0', '2 DATE\n3 PHRASE when young'],
  ['2 DATE @#DJULIAN@ 1700', '7.0', '2 DATE JULIAN 1700'],
  ['2 DATE 44 B.C.', '7.0', '2 DATE 44 BCE'],
  ['2 DATE 1700/01', '7.0', '2 DATE 1701\n3 PHRASE 1700/01'],
  ['2 AGE INFANT', '7.0', '2 AGE < 1y\n3 PHRASE Infant'],
])('%s', (line, to, want) => expect(conv(file551('0 @I1@ INDI', '1 BIRT', line), to as Dialect).text).toContain(want));

test('7.0 dates and ages go back', () => {
  const t = ['0 HEAD', '1 GEDC', '2 VERS 7.0', '0 @I1@ INDI', '1 BIRT', '2 DATE 1930', '3 PHRASE about the war', '2 AGE < 8y', '3 PHRASE Child', '1 DEAT', '2 DATE JULIAN 1700', '0 TRLR'].join('\n');
  const out = conv(t, '5.5.1').text;
  expect(out).toContain('2 DATE INT 1930 (about the war)');
  expect(out).toContain('2 AGE CHILD');
  expect(out).toContain('2 DATE @#DJULIAN@ 1700');
});
test('living and not married survive 7.0, and come back as not sure from 5.5.1', () => {
  const t = readFileSync('tests/fixtures/rich-70.ged', 'utf8');
  const old = conv(t, '5.5.1');
  expect(old.text).toMatch(/\n1 _NO DEAT/);
  const back = storedToTree(toStored(parseGedcom(old.text)).stored);
  expect([...back.people.values()].map((p) => p.living)).not.toContain('living');
  expect(old.notes.some((n) => /no death/i.test(n.what))).toBe(true);
  expect(old.text).toMatch(/\n1 _SEX X/);
  expect(old.text).toMatch(/PEDI stepchild by choice/);
  expect(old.text).toMatch(/INT 1990 \(autumn of 1990\)/);
  expect(old.text).toMatch(/\n1 _UID /);
  expect(old.notes.some((n) => /custom tags/i.test(n.what))).toBe(true);
});
test('a confirmed death with no date stays a death in both versions', () => {
  for (const to of ['5.5.1', '7.0'] as const) {
    const out = conv(file551('0 @I1@ INDI', '1 DEAT Y'), to).text;
    expect(storedToTree(toStored(parseGedcom(out)).stored).people.get('I1')!.living).toBe('deceased');
  }
});
test('an empty death entry stays not sure in both versions', () => {
  for (const to of ['5.5.1', '7.0'] as const) {
    const out = conv(file551('0 @I1@ INDI', '1 DEAT'), to).text;
    expect(storedToTree(toStored(parseGedcom(out)).stored).people.get('I1')!.living).toBe('not-sure');
  }
});
test('unknown file types are kept, with a note', () => {
  const r = conv(file551('0 @O1@ OBJE', '1 FILE a.xyz', '2 FORM xyz'), '7.0');
  expect(r.text).toContain('_FORM xyz');
  expect(r.notes.some((n) => /xyz/.test(n.what))).toBe(true);
});
