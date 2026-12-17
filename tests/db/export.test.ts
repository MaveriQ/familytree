import { expect, test } from 'vitest';
import { exportFor } from '@/server/dal/export';
import { Forbidden } from '@/server/dal/tree';
import { editor, owner, seeded, viewer } from './helpers';

test('who may export what', async () => {
  const d = await seeded('rich-70.ged');
  await expect(exportFor(d, viewer, '7.0', 'include')).rejects.toBeInstanceOf(Forbidden);
  await expect(exportFor(d, editor, '7.0', 'include')).rejects.toBeInstanceOf(Forbidden);
  expect((await exportFor(d, owner, '7.0', 'include')).text).toContain('_MILT');
  expect((await exportFor(d, viewer, '5.5.1', 'leave-out')).text).not.toContain('Lenny');
});
test('file names say the version and whether living people were left out', async () => {
  const d = await seeded('rich-70.ged');
  expect((await exportFor(d, owner, '7.0', 'include')).fileName).toMatch(/^family-tree-\d{4}-\d{2}-\d{2}-7\.0\.ged$/);
  expect((await exportFor(d, editor, '5.5.1', 'leave-out')).fileName).toMatch(/-5\.5\.1-without-living\.ged$/);
});
