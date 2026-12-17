import { expect, test } from 'vitest';
import { focusMembers } from '@/layout/focus-members';
import { bigFamily, cousins, halfSiblings, makeTree, mixedSiblings, uncleNiece } from '../fixtures/families';

const none = new Set<string>();
test('cousins around Adam', () => {
  const m = focusMembers(cousins, 'Adam', none);
  expect(Object.fromEntries(m.rows)).toEqual({ Adam: 0, Noor: 0, Bilal: 0, Lina: 0, Tariq: -1, Rana: -1,
    Yusuf: -1, Salma: -1, Omar: -2, Huda: -2, Kareem: 1 });
  expect(m.row0).toEqual(['Bilal', 'Adam', 'Noor', 'Lina']);
  expect([m.folds, m.pills]).toEqual([[], []]);
});
test('pills', () => {
  const m = focusMembers(cousins, 'Tariq', none);
  expect(m.pills).toContainEqual({ personId: 'Adam', side: 'below', text: '▼ partner and 1 child' });
});
test('a large group folds, but not someone married within the view', () => {
  const m = focusMembers(bigFamily, 'Adam', none);
  expect(m.folds).toEqual([{ key: 'siblings:Adam:f2:birth', ofPerson: 'Adam', familyId: 'f2', link: 'birth', people: ['S1', 'S2', 'S3', 'S4', 'S5', 'S6'], label: '6 siblings' }]);
  expect(m.row0).toEqual(['siblings:Adam:f2:birth', 'Bilal', 'Adam', 'Noor', 'Lina']); // Bilal is married to Lina
  const open = focusMembers(bigFamily, 'Adam', new Set(['siblings:Adam:f2:birth']));
  expect(open.folds).toEqual([]);
  expect(open.row0).toHaveLength(10);
  const lina = focusMembers(bigFamily, 'Lina', none); // Bilal is her husband; his brother Adam is married to her sister Noor
  expect(lina.row0).toEqual(['Noor', 'Lina', 'Bilal', 'Adam', 'siblings:Bilal:f2:birth']);
});
test('half-siblings, from both sides', () => {
  const yan = focusMembers(halfSiblings, 'Yan', none);
  expect(Object.fromEntries(yan.rows)).toEqual({ Yan: 0, Zed: 0, Aida: -1 });
  expect(yan.pills).toHaveLength(2);
  expect(yan.pills).toEqual(expect.arrayContaining([
    { personId: 'Zed', side: 'above', text: '▲ parent' }, { personId: 'Aida', side: 'below', text: '▼ partner' }]));
  const zed = focusMembers(halfSiblings, 'Zed', none);
  expect(Object.fromEntries(zed.rows)).toEqual({ Zed: 0, Yan: 0, Sami: -1, Aida: -1 });
  expect(zed.pills).toEqual([]);
});
test('full and half siblings fold separately', () => {
  const m = focusMembers(mixedSiblings, 'Zed', none);
  expect(m.folds.map(f => [f.key, f.people.length])).toEqual([['siblings:Zed:f1:birth', 4], ['siblings:Zed:f2:birth', 4]]);
});
test('two roles, one place', () => {
  const m = focusMembers(uncleNiece, 'Salma', none);
  expect([m.rows.get('Musa'), m.rows.get('Tariq'), m.rows.get('Omar')]).toEqual([0, -1, -1]);
  expect(m.row0.filter(x => x === 'Musa')).toHaveLength(1);
});
test('nobody else', () => {
  expect(focusMembers(makeTree({ a: { partners: ['Solo'] } }), 'Solo', none).row0).toEqual(['Solo']);
});
