import { expect, test } from 'vitest';
import { nameKey, similarNames } from '@/import/names';

test.each([
  ['Ilma ud Deen', 'Ilma Deen', true], ['Sumeera Rahat', 'Sumaira Rahat', true], ['Tarik Faiz', 'Tarik', true],
  ['Rukhsana Bano', 'Rukhsana (Bano)', true], ['Nadia', 'Apa Nadia', true], ['Nadia', 'Nadir', false],
  ['Tarik Faiz', 'Faiz', false], ['Sami Khan', 'Sami Qureshi', false],
])('%s ~ %s', (a, b, want) => expect(similarNames(a, b)).toBe(want));
test('exact names differ only in case, spaces and slashes', () => {
  expect(nameKey('Omar /Aziz/')).toBe(nameKey('omar  aziz'));
  expect(nameKey('Rukhsana Bano')).not.toBe(nameKey('Rukhsana (Bano)'));
});
