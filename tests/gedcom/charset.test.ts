import { expect, test } from 'vitest';
import { decodeGedcom } from '@/gedcom/charset';

const small = (name: string, char = 'UTF-8') => ['0 HEAD', '1 GEDC', '2 VERS 5.5.1', `1 CHAR ${char}`, '0 @I1@ INDI', `1 NAME ${name}`, '0 TRLR'].join('\n');
test.each([
  ['utf-8 with BOM', Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from(small('یوسف'))])],
  ['utf-16le', Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(small('یوسف'), 'utf16le')])],
  ['plain utf-8', Buffer.from(small('یوسف'))],
  ['ansi', Buffer.from(small('Jos\xe9', 'ANSI'), 'latin1')],
])('%s', (_, bytes) => expect(decodeGedcom(new Uint8Array(bytes))).toMatch(/یوسف|José/));
test('ANSEL is refused with a reason', () => {
  expect(() => decodeGedcom(new Uint8Array(Buffer.from(small('A', 'ANSEL'))))).toThrow(/ANSEL/);
});
test('bytes that are not UTF-8 name the line', () => {
  const bytes = Buffer.concat([Buffer.from(small('A').split('\n').slice(0, 5).join('\n') + '\n1 NAME J'), Buffer.from([0xe9]), Buffer.from('\n0 TRLR')]);
  expect(() => decodeGedcom(new Uint8Array(bytes))).toThrow(/Line 6/);
});
