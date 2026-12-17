import { expect, test } from 'vitest';
import { parseGedcom } from '@/gedcom/parse';

const file = (...l: string[]) => ['0 HEAD', '1 GEDC', '2 VERS 7.0', ...l, '0 TRLR'].join('\n');
test('nests records', () => {
  const f = parseGedcom(file('0 @I1@ INDI', '1 NAME Omar /Aziz/', '1 BIRT', '2 DATE 1950'));
  expect(f.version).toBe('7.0');
  const p = f.records.find(r => r.tag === 'INDI')!;
  expect(p.xref).toBe('@I1@');
  expect(p.children[1].children[0]).toMatchObject({ tag: 'DATE', value: '1950', line: 7 });
});
test('joins long text', () => {
  const f = parseGedcom(file('0 @N1@ NOTE one', '1 CONC  two', '1 CONT three', '1 CONT @@four'));
  expect(f.records[1].value).toBe('one two\nthree\n@four');
  expect(f.records[1].children).toEqual([]);
});
test('accepts a byte order mark, Windows line endings, indents and blank lines', () => {
  const f = parseGedcom('\uFEFF' + file('', '0 @I1@ INDI', '  1 NAME Omar').replace(/\n/g, '\r\n'));
  expect(f.records[1].children[0].value).toBe('Omar');
});
test.each([
  ['not gedcom at all', 1], [file('0 @I1@ INDI', '2 DATE 1950'), 5], [file('hello'), 4], ['', 1],
])('reports the line of a broken file', (text, line) => {
  expect(() => parseGedcom(text)).toThrow(expect.objectContaining({ line }));
});
