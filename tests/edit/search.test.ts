import { expect, test } from 'vitest';
import { rankName } from '@/edit/search';

test('search ranks an exact name ahead of a spelling variant and supports Urdu prefixes', () => {
  expect(rankName('Salma', 'Salma')).toBeGreaterThan(rankName('Salmaa', 'Salma'));
  expect(rankName('Salmaa', 'Salma')).toBeGreaterThan(0);
  expect(rankName('نور', 'نو')).toBeGreaterThan(0);
  expect(rankName('Salma', 'Pat')).toBe(0);
});
