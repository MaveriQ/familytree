import { expect, test } from 'vitest';
import { packRow } from '@/layout/pack';
import { labelSize } from '@/layout/measure';

test('packRow', () => {
  expect(packRow([{ width: 100, want: 0 }, { width: 100, want: 500 }], 20)).toEqual([0, 500]);
  expect(packRow([{ width: 100, want: 50 }, { width: 100, want: 50 }], 20)).toEqual([-10, 110]);
});
test('packRow keeps the order and pools three that collide', () => {
  const xs = packRow([{ width: 100, want: 0 }, { width: 100, want: 0 }, { width: 100, want: 0 }], 20);
  expect(xs).toEqual([-120, 0, 120]);
  expect(packRow([], 20)).toEqual([]);
});
test('labelSize', () => {
  expect(labelSize('first cousins', 2)).toEqual({ lines: ['first cousins'], w: 13 * 7.5 + 16, h: 18 });
  const long = labelSize('married · first cousins once removed', 2);
  expect(long.lines).toHaveLength(2);
  expect(long.lines.join(' ')).toBe('married · first cousins once removed');
  expect(long.h).toBe(36);
  expect(labelSize('married · first cousins once removed', 1).lines).toHaveLength(1);
});
