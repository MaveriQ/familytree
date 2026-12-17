import { expect, test } from 'vitest';
import { storedToTree } from '@/gedcom/derive';
import { parseGedcom } from '@/gedcom/parse';
import { toStored } from '@/gedcom/store';
import { accessFor } from '@/server/access';
import { file551 } from '../fixtures/gedcom-text';

const oneStored = (...lines: string[]) => toStored(parseGedcom(file551('0 @I1@ INDI', '1 NAME A /B/', ...lines))).stored;

test.each([
  [['1 DEAT Y'], 'deceased'], [['1 DEAT', '2 DATE 1990'], 'deceased'], [['1 BURI'], 'deceased'], [['1 CREM'], 'deceased'],
  [['1 DEAT'], 'not-sure'], [[], 'not-sure'], [['1 NO DEAT'], 'living'], [['1 NO DEAT', '1 DEAT Y'], 'deceased'],
])('who counts as living: %j', (lines, living) => {
  expect(storedToTree(oneStored(...lines)).people.get('I1')!.living).toBe(living);
});
test('an empty or unconfirmed death entry stays private, and viewers see "basic"', () => {
  const tree = storedToTree(oneStored('1 DEAT'));
  expect(accessFor({ id: 'v', name: 'V', role: 'viewer' }, tree).see('I1')).toBe('basic');
});
