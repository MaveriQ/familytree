import { expect, test } from 'vitest';
import { relationToMe } from '@/domain/relation';
import { adopted, cousins, halfSiblings, makeTree } from '../fixtures/families';

test.each([
  ['Adam', 'Adam', 'you'], ['Adam', 'Rana', 'your mother'], ['Adam', 'Omar', 'your grandfather'],
  ['Adam', 'Huda', 'your grandmother'],
  ['Kareem', 'Omar', 'your great-grandfather, and in other ways'], ['Omar', 'Adam', 'your grandson'],
  ['Adam', 'Bilal', 'your brother'], ['Adam', 'Salma', "your mother's sister"], ['Salma', 'Adam', "your sister's son"],
  ['Adam', 'Lina', 'your first cousin'], ['Lina', 'Kareem', "your sister's son, and in other ways"],
  ['Kareem', 'Lina', "your mother's sister, and in other ways"],
  ['Adam', 'Noor', 'your wife, and your first cousin'], ['Tariq', 'Rana', 'your wife'],
  ['Tariq', 'Omar', 'your father-in-law'], ['Tariq', 'Huda', 'your mother-in-law'],
  ['Omar', 'Tariq', 'your son-in-law'], ['Rana', 'Noor', "your sister's daughter"],
  ['Rana', 'Yusuf', 'your brother-in-law'], ['Bilal', 'Noor', 'your first cousin'],
  ['Tariq', 'Salma', 'your sister-in-law'],
  ['Adam', 'Yusuf', "your mother's sister's husband"], ['Tariq', 'Yusuf', null],
])('%s sees %s', (me, other, text) => expect(relationToMe(cousins, me, other)).toBe(text));
test('half and adopted', () => {
  expect(relationToMe(halfSiblings, 'Zed', 'Yan')).toBe('your half-brother');
  expect(relationToMe(adopted, 'Dan', 'Fay')).toBeNull();
});

test('a spouse’s brother is a brother-in-law and an unmarried partner’s brother keeps the descriptive label', () => {
  const tree = makeTree({
    parents: { partners: ['Omar', 'Huda'], children: ['Rana', 'Tariq'] },
    otherParents: { partners: ['Ben', 'Amy'], children: ['Yusuf', 'Dan'] },
    couple: { partners: ['Yusuf', 'Rana'] },
  });
  expect(relationToMe(tree, 'Yusuf', 'Tariq')).toBe('your brother-in-law');
  expect(relationToMe(tree, 'Amy', 'Rana')).toBe('your daughter-in-law');
  expect(relationToMe(tree, 'Dan', 'Rana')).toBe('your sister-in-law');
  tree.families.get('couple')!.coupleStatus = 'not-stated';
  expect(relationToMe(tree, 'Yusuf', 'Tariq')).toBe("your partner's brother");
});
