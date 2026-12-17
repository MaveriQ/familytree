import { expect, test } from 'vitest';
import { file551 } from '../fixtures/gedcom-text';
import { applyPendingImport, reviewImport, uploadImport } from '@/server/dal/imports';
import { loadStored } from '@/server/dal/tree';
import { exportFor } from '@/server/dal/export';
import { allSuggested } from '../fixtures/stored';
import { freshDb, owner, seededText } from './helpers';
import type { Node } from '@/gedcom/node';

const family = (...extra: string[]) => file551('0 @I1@ INDI', '1 NAME Dad Test', '1 SEX M', '1 FAMS @F1@', '0 @I2@ INDI', '1 NAME Mum Test', '1 SEX F', '1 FAMS @F1@',
  '0 @I3@ INDI', '1 NAME Amy Test', '2 GIVN Amy', ...extra.filter((l) => l.startsWith('NAME:')).map((l) => l.slice(5)), '1 SEX F', '1 FAMC @F1@', ...extra.filter((l) => l.startsWith('LINK:')).map((l) => l.slice(5)),
  '0 @F1@ FAM', '1 HUSB @I1@', '1 WIFE @I2@', '1 CHIL @I3@');
const count = (ns: Node[], tag: string, value: string): number => ns.reduce((n, x) => n + (x.tag === tag && x.value === value ? 1 : 0) + count(x.children, tag, value), 0);

async function importText(d: Awaited<ReturnType<typeof freshDb>>, text: string) {
  const id = await uploadImport(d, owner, 'more.ged', Buffer.from(text));
  const { review, based } = await reviewImport(d, owner, id, {});
  if (review.nothingNew) return 'nothing-new';
  return applyPendingImport(d, owner, id, allSuggested(review, {}), based);
}

test('importing a richer version of the same people twice adds each thing once, after a trip through PostgreSQL', async () => {
  const d = await seededText(family('LINK:2 NOTE first'));
  const richer = family('NAME:2 NICK Ami', 'LINK:2 NOTE first', 'LINK:2 NOTE second');
  expect(await importText(d, richer)).toMatchObject({ actionId: expect.any(Number) });
  const after = await loadStored(d);
  const amy = after.people.find((p) => p.id === 'I3')!;
  const nodes = amy.units.map((u) => u.node);
  const link = after.families[0].children[0];
  expect([count(nodes, 'GIVN', 'Amy'), count(nodes, 'NICK', 'Ami')]).toEqual([1, 1]);
  expect([count([...link.onPerson, ...link.onFamily], 'NOTE', 'first'), count([...link.onPerson, ...link.onFamily], 'NOTE', 'second')]).toEqual([1, 1]);
  expect(await importText(d, richer)).toBe('nothing-new');                    // a third review has nothing new
  const text = (await exportFor(d, owner, '5.5.1', 'include')).text;
  expect([...text.matchAll(/2 GIVN Amy/g)]).toHaveLength(1);
  expect([...text.matchAll(/NOTE first/g)]).toHaveLength(1);
});
