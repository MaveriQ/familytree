import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import type { Dialect } from '@/gedcom/node';
import { parseGedcom } from '@/gedcom/parse';
import { toStored } from '@/gedcom/store';
import { writeGedcom } from '@/gedcom/write';
import { file551 } from '../fixtures/gedcom-text';
import { sameMeaning } from '../gedcom-meaning';

const roundTrip = (text: string, v: Dialect) => writeGedcom(toStored(parseGedcom(text)).stored, v).text;

test.each([['rich-551.ged', '5.5.1'], ['rich-70.ged', '7.0'], ['sample.ged', '5.5.1']] as const)(
  '%s comes back with the same meaning', (name, v) => {
    const text = readFileSync(`tests/fixtures/${name}`, 'utf8');
    expect(sameMeaning(text, roundTrip(text, v))).toEqual([]);
    expect(sameMeaning(roundTrip(text, v), roundTrip(roundTrip(text, v), v))).toEqual([]);
  });
test('exactly one submitter, and the file\'s own is kept', () => {
  const t = readFileSync('tests/fixtures/rich-551.ged', 'utf8');
  const out = roundTrip(t, '5.5.1');
  expect(out.match(/^1 SUBM /gm)).toHaveLength(1);
  expect(out).toMatch(/^1 SUBM @U1@$/m);
  const none = roundTrip(file551('0 @I1@ INDI'), '5.5.1');
  expect(none.match(/^1 SUBM /gm)).toHaveLength(1);
});
test('the checker notices a lost fact, a changed value and a moved link', () => {
  const t = readFileSync('tests/fixtures/rich-551.ged', 'utf8');
  expect(sameMeaning(t, t.replace(/\n1 OCCU [^\n]*/, ''))).not.toEqual([]);
  expect(sameMeaning(t, t.replace('ABT 1930', 'ABT 1931'))).not.toEqual([]);
  expect(sameMeaning(t, t.replace('1 CHIL @I3@', '1 CHIL @I4@'))).not.toEqual([]);
});
test('long text is split for 5.5.1 and kept whole for 7.0', () => {
  const s = toStored(parseGedcom(file551('0 @N1@ NOTE ' + 'word '.repeat(80)))).stored;
  const out = writeGedcom(s, '5.5.1').text;
  expect(Math.max(...out.split('\n').map((l) => l.length))).toBeLessThanOrEqual(255);
  expect(parseGedcom(out).records.find((r) => r.tag === 'NOTE')!.value).toBe('word '.repeat(80));
});
describe('values', () => {
  test('newlines and @ survive', () => {
    const t = file551('0 @N1@ NOTE a@@b', '1 CONT second line', '1 CONT');
    expect(sameMeaning(t, roundTrip(t, '5.5.1'))).toEqual([]);
    expect(roundTrip(t, '5.5.1')).toMatch(/NOTE a@@b\n1 CONT second line\n1 CONT\n/);
  });
});
