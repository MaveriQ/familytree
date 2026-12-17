import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { storedToTree } from '@/gedcom/derive';
import type { StoredTree } from '@/gedcom/node';
import { parseGedcom } from '@/gedcom/parse';
import { toStored } from '@/gedcom/store';
import { writeGedcom } from '@/gedcom/write';
import { accessFor, type Access, type Member } from '@/server/access';
import { checksFor, storedFor, treeFor } from '@/server/redact';
import { cousins } from '../fixtures/families';
import { addFamilyUnit, addNameChild, addUnit, declareTag, familyOf, setChildLink, setUnit } from '../fixtures/stored';
import { danglingPointers } from '../gedcom-meaning';

const viewer: Member = { id: 'v', name: 'V', role: 'viewer' };
const editor: Member = { id: 'e', name: 'E', role: 'editor' };
const owner: Member = { id: 'o', name: 'O', role: 'owner' };

// rich-70.ged: Lena Hart (I2) is living: other name Lenny Hart, BIRT 1960, SNOTE @N2@ "private note text", a citation, _HOBBY chess
const base = toStored(parseGedcom(readFileSync('tests/fixtures/rich-70.ged', 'utf8'))).stored;
const variants: [string, (s: StoredTree) => void][] = [
  ['another birth date', (s) => setUnit(s, 'I2', 'BIRT', '2 DATE 1961')],
  ['another other name', (s) => addUnit(s, 'I2', '1 NAME Leni /Hart/')],
  ['adopted, not birth', (s) => setChildLink(s, 'I2', 'adopted')],
  ['a marriage record', (s) => addFamilyUnit(s, familyOf(s, 'I2'), '1 MARR Y')],
  ['a divorce record', (s) => addFamilyUnit(s, familyOf(s, 'I2'), '1 DIV Y')],
  ['a note and a source', (s) => addUnit(s, 'I2', '1 NOTE private', '1 SOUR @S1@')],
  ['a custom field', (s) => addUnit(s, 'I2', '1 _SECRET x')],
  ['a note under a place', (s) => setUnit(s, 'I2', 'BIRT', '2 PLAC Leeds', '3 NOTE hidden')],
  ['a source under a name', (s) => addNameChild(s, 'I2', '2 SOUR @S1@')],
  ['a custom tag declared only for this person', (s) => { addUnit(s, 'I2', '1 _HOBBY2 chess'); declareTag(s, '_HOBBY2'); }],
  ['an association to this person from a deceased one', (s) => addUnit(s, 'I4', '1 ASSO @I2@', '2 RELA friend')],
  ['a date phrase', (s) => setUnit(s, 'I2', 'BIRT', '2 DATE 1960', '3 PHRASE in the spring')],
  ['said to be living', (s) => addUnit(s, 'I2', '1 NO DEAT')],
];

test.each(variants)('a view-only member cannot tell %s', (_, change) => {
  const other = structuredClone(base); change(other);
  const see = (s: StoredTree) => {
    const tree = storedToTree(s), a = accessFor(viewer, tree);
    return JSON.stringify([treeFor(a, tree), checksFor(a, tree),
      writeGedcom(storedFor(a, s, 'leave-out'), '7.0'), writeGedcom(storedFor(a, s, 'leave-out'), '5.5.1')]);   // text and conversion notes
  };
  expect(see(other)).toBe(see(base));
});
test.each(variants)('an export without living people cannot tell %s', (_, change) => {
  const other = structuredClone(base); change(other);
  const out = (s: StoredTree) => JSON.stringify((['7.0', '5.5.1'] as const).map((v) => writeGedcom(storedFor(accessFor(editor, storedToTree(s)), s, 'leave-out'), v)));
  expect(out(other)).toBe(out(base));           // text, schema declarations and conversion notes alike
});
test('a deceased person is shown to viewers without sources, notes or unknown fields, and without a header', () => {
  const tree = storedToTree(base);
  const text = writeGedcom(storedFor(accessFor(viewer, tree), base, 'leave-out'), '7.0').text.replace('1 SOUR FAMILYTREE\n', '');
  expect(text).toMatch(/BURI/);
  expect(text).not.toMatch(/\bSOUR\b|\bSNOTE\b|\bNOTE\b|_MILT|\bUID\b|\bCHAN\b|\bSCHMA\b|\bCOPR\b|\bASSO\b/);
});
test("an editor's export without living people keeps what deceased people point to and nothing else", () => {
  const text = writeGedcom(storedFor(accessFor(editor, storedToTree(base)), base, 'leave-out'), '7.0').text;
  expect(text).not.toMatch(/0 @N2@ SNOTE/);          // N2 is pointed to only by living I2
  expect(text).toMatch(/0 @N1@ SNOTE/);              // N1 is pointed to by a deceased person
  expect(text).not.toMatch(/_HOBBY|chess|Lenny|private note text/);
  expect(text).toMatch(/_MILT https:/);              // a deceased person's custom fact keeps its declaration
});
test.each(['viewer', 'editor'] as const)('no pointer in a %s export leads nowhere', (role) => {
  const m: Member = { id: 'x', name: 'X', role };
  for (const v of ['7.0', '5.5.1'] as const) {
    const text = writeGedcom(storedFor(accessFor(m, storedToTree(base)), base, 'leave-out'), v).text;
    expect(danglingPointers(text)).toEqual([]);
  }
});
test('room for partial access: a hidden person disappears with their links', () => {
  const a = { ...accessFor(owner, cousins), see: (id: string) => (id === 'Noor' ? 'none' : 'full') } as Access;
  const data = treeFor(a, cousins);
  expect(data.people.map((p) => p.id)).not.toContain('Noor');
  expect(JSON.stringify(data.families)).not.toContain('Noor');
});
test('the owner gets everything', () => {
  const tree = storedToTree(base);
  expect(storedFor(accessFor(owner, tree), base, 'include')).toEqual(base);
});
