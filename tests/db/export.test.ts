import { expect, test } from 'vitest';
import { latestActionId } from '@/server/dal/action';
import { exportFor } from '@/server/dal/export';
import { Forbidden } from '@/server/dal/tree';
import { editor, owner, seeded, viewer } from './helpers';

test('who may export what', async () => {
  const d = await seeded('rich-70.ged');
  await expect(exportFor(d, viewer, '7.0', 'include')).rejects.toBeInstanceOf(Forbidden);
  await expect(exportFor(d, editor, '7.0', 'include')).rejects.toBeInstanceOf(Forbidden);
  expect((await exportFor(d, owner, '7.0', 'include')).text).toContain('_MILT');
  await expect(exportFor(d, viewer, '5.5.1', 'leave-out')).rejects.toBeInstanceOf(Forbidden);
  await expect(exportFor(d, editor, '5.5.1', 'leave-out')).rejects.toBeInstanceOf(Forbidden);
  expect((await exportFor(d, owner, '5.5.1', 'leave-out')).text).not.toContain('Lenny');
});
test('file names say the version and whether living people were left out', async () => {
  const d = await seeded('rich-70.ged');
  expect((await exportFor(d, owner, '7.0', 'include')).fileName).toMatch(/^family-tree-\d{4}-\d{2}-\d{2}-7\.0\.ged$/);
  expect((await exportFor(d, owner, '5.5.1', 'leave-out')).fileName).toMatch(/-5\.5\.1-without-living\.ged$/);
});


test('export audit entries leave the tree revision unchanged', async () => {
  const d = await seeded('rich-70.ged');
  const before = await latestActionId(d);
  await exportFor(d, owner, '7.0', 'leave-out');
  expect(await latestActionId(d)).toBe(before);
  expect(await d.selectFrom('actions').select(['kind', 'member_id', 'summary']).where('kind', '=', 'export').execute())
    .toEqual([{ kind: 'export', member_id: owner.id, summary: expect.stringMatching(/-7\.0-without-living\.ged$/) }]);
});
