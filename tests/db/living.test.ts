import { expect, test } from 'vitest';
import { file551 } from '../fixtures/gedcom-text';
import { latestActionId } from '@/server/dal/action';
import { listHistory, personHistory } from '@/server/dal/history';
import { listNotDeceased, markDeceased } from '@/server/dal/living';
import { Forbidden, loadStored, readTreeFor } from '@/server/dal/tree';
import { editor, owner, seeded, seededText, viewer } from './helpers';
import { dump, reverseAction } from './reverse';

test('marking people deceased is one action and shows their details to viewers', async () => {
  const d = await seeded('rich-70.ged');
  const { rows, based } = await listNotDeceased(d, editor);
  expect(rows.map((r) => r.id)).toContain('I2');
  const res = await markDeceased(d, editor, ['I2'], based);
  expect(res).toMatchObject({ actionId: expect.any(Number) });
  const view = (await readTreeFor(d, viewer))!;
  expect(view.data.people.find((p) => p.id === 'I2')!.living).toBe('deceased');
  expect((await listNotDeceased(d, editor)).rows.map((r) => r.id)).not.toContain('I2');
  const ch = await d.selectFrom('changes').where('action_id', '=', (res as { actionId: number }).actionId).select('table_name').execute();
  expect(new Set(ch.map((c) => c.table_name))).toEqual(new Set(['people']));
});
test('an empty death entry becomes a confirmed death, not a second one', async () => {
  const d = await seededText(file551('0 @I1@ INDI', '1 NAME A /B/', '1 DEAT'));
  await markDeceased(d, editor, ['I1'], await latestActionId(d));
  expect((await loadStored(d)).people[0].units.filter((u) => u.node.tag === 'DEAT').map((u) => u.node.value)).toEqual(['Y']);
});
test('two people marking at once: one applies, the other is told the list is out of date', async () => {
  const d = await seeded('rich-70.ged');
  const { based } = await listNotDeceased(d, editor);
  const [a, b] = await Promise.all([markDeceased(d, editor, ['I2'], based), markDeceased(d, owner, ['I3'], based)]);
  expect([a, b].filter((r) => 'actionId' in r)).toHaveLength(1);
  expect([a, b].filter((r) => 'stale' in r)).toHaveLength(1);
  expect(await d.selectFrom('actions').where('kind', '=', 'mark-deceased').select('id').execute()).toHaveLength(1);
});
test('viewers cannot see or change the list', async () => {
  const d = await seeded('rich-70.ged');
  await expect(listNotDeceased(d, viewer)).rejects.toBeInstanceOf(Forbidden);
  await expect(markDeceased(d, viewer, ['I2'], 0)).rejects.toBeInstanceOf(Forbidden);
});
test('a list that is out of date changes nothing', async () => {
  const d = await seeded('rich-70.ged');
  const { based } = await listNotDeceased(d, editor);
  await markDeceased(d, editor, ['I2'], based);
  expect(await markDeceased(d, editor, ['I3'], based)).toEqual({ stale: true });
});
test('an unknown id changes nothing', async () => {
  const d = await seeded('rich-70.ged');
  const before = await dump(d);
  await expect(markDeceased(d, editor, ['I2', 'nobody'], await latestActionId(d))).rejects.toThrow(/nobody/);
  expect(await dump(d)).toEqual(before);
});
test('history is for owners and editors, and names who did it', async () => {
  const d = await seeded('rich-70.ged');
  await markDeceased(d, editor, ['I2'], await latestActionId(d));
  const h = await listHistory(d, owner);
  expect(h[0]).toMatchObject({ memberName: 'Local editor', kind: 'mark-deceased', summary: 'Marked 1 person as deceased' });
  await expect(listHistory(d, viewer)).rejects.toBeInstanceOf(Forbidden);
  expect((await personHistory(d, editor, 'I2')).map((x) => x.kind)).toEqual(['mark-deceased', 'import']);
});
test('reversing the marking restores the earlier tree exactly', async () => {
  const d = await seeded('rich-70.ged');
  const before = await dump(d);
  const r = await markDeceased(d, editor, ['I2'], await latestActionId(d)) as { actionId: number };
  await reverseAction(d, r.actionId);
  expect(await dump(d)).toEqual(before);
});
