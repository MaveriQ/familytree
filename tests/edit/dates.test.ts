import { expect, test } from 'vitest';
import { dateInput, displayDate } from '@/edit/dates';

test('recognises common approximate dates and retains unparsed phrases', () => {
  expect(dateInput('between 1950 and 1955', '7.0').value).toBe('BET 1950 AND 1955');
  expect(dateInput('about 1930', '5.5.1').value).toBe('ABT 1930');
  expect(dateInput('after the move', '5.5.1').value).toBe('(after the move)');
  expect(displayDate({ tag: 'DATE', ...dateInput('after the move', '7.0') })).toBe('after the move');
});
