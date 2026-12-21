import { expect, test } from 'vitest';
import { relationToMe } from '@/domain/relation';
import { adopted, cousins, halfSiblings } from '../fixtures/families';

test.each([
  ['Adam', 'Adam', 'you'], ['Adam', 'Rana', 'your mother'], ['Adam', 'Omar', "your mother's father"],
  ['Kareem', 'Omar', 'your great-grandfather, and in other ways'], ['Omar', 'Adam', 'your grandson'],
  ['Adam', 'Bilal', 'your brother'], ['Adam', 'Salma', "your mother's sister"], ['Salma', 'Adam', "your sister's son"],
  ['Adam', 'Lina', 'your first cousin'], ['Lina', 'Kareem', "your sister's son, and in other ways"],
  ['Kareem', 'Lina', "your mother's sister, and in other ways"],
  ['Adam', 'Noor', 'your wife, and your first cousin'], ['Tariq', 'Rana', 'your wife'],
  ['Tariq', 'Omar', "your wife's father"], ['Tariq', 'Huda', "your wife's mother"],
  ['Tariq', 'Salma', "your wife's sister"],
  ['Adam', 'Yusuf', "your mother's sister's husband"], ['Tariq', 'Yusuf', null],
])('%s sees %s', (me, other, text) => expect(relationToMe(cousins, me, other)).toBe(text));
test('half and adopted', () => {
  expect(relationToMe(halfSiblings, 'Zed', 'Yan')).toBe('your half-brother');
  expect(relationToMe(adopted, 'Dan', 'Fay')).toBeNull();
});
