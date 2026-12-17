import { expect, test } from 'vitest';
import { matchFamilies, matchPeople } from '@/import/match';
import { emptyStored } from '@/gedcom/node';
import { onePerson, sample, second, withExtraPerson } from '../fixtures/stored';

test('the second file: 8 certain, 4 asked, none new', () => {
  const m = matchPeople(sample, second);
  expect(m.filter((x) => x.result === 'same')).toHaveLength(8);
  const asked = m.filter((x) => x.result === 'ask');
  expect(asked.map((x) => x.candidates[0].personId).sort()).toEqual(['I3', 'I4', 'I5', 'I9']);
  expect(m.filter((x) => x.result === 'new')).toEqual([]);
});
test('relatives give a candidate support, and say why', () => {
  const m = matchPeople(sample, second).find((x) => x.incomingId === 'I2')!;
  expect(m.candidates[0]).toMatchObject({ personId: 'I4' });
  expect(m.candidates[0].why).toEqual(['same partner', 'same children']);
});
test('a person with a similar name and no relatives in the file is still asked about, never matched or added silently', () => {
  const m = matchPeople(sample, onePerson('Saalma /Aziz/', 'F'))[0];
  expect(m.result).toBe('ask');
  expect(m.candidates[0]).toMatchObject({ personId: 'I4', why: [] });
});
test('importing into an empty tree matches nothing', () => {
  expect(matchPeople(emptyStored(), second).every((x) => x.result === 'new')).toBe(true);
});
test('two people with the same name are asked about, not guessed', () => {
  const twins = withExtraPerson(sample, { id: 'I99', name: 'Adam /Aziz/', sex: 'M' });
  const m = matchPeople(twins, onePerson('Adam /Aziz/', 'M'))[0];
  expect(m.result).toBe('ask');
  expect(m.candidates.map((c) => c.personId).sort()).toEqual(['I7', 'I99']);
});
test('different sex is never the same person', () => {
  expect(matchPeople(sample, onePerson('Adam /Aziz/', 'F'))[0].result).toBe('new');
});
test('families match when their partners are matched', () => {
  const people = new Map(matchPeople(sample, second).map((m) => [m.incomingId, m.candidates[0]?.personId]).filter((e): e is [string, string] => !!e[1]));
  expect([...matchFamilies(sample, second, people)]).toEqual([['F1', 'F3'], ['F2', 'F2']]);
});
test('a family with an unmatched partner is new', () => {
  const people = new Map([['I1', 'I6']]);
  expect(matchFamilies(sample, second, people).get('F1')).toBeNull();
});
