import { expect, test } from 'vitest';
import { readTreeFor } from '@/server/dal/tree';
import { editor, freshDb, owner, seeded, viewer } from '../db/helpers';

test('an empty tree reads as nothing, for anyone who may read', async () => {
  const d = await freshDb();
  expect(await readTreeFor(d, owner)).toBeNull();
  expect(await readTreeFor(d, viewer)).toBeNull();
});
test("the viewer-role page data has no living person's details", async () => {
  const d = await seeded('rich-70.ged');
  const v = (await readTreeFor(d, viewer))!;
  expect(JSON.stringify(v)).not.toMatch(/Lenny|1960|private note text|chess/);
  expect(v.can).toEqual(['read', 'export-without-living']);
});
test('the editor sees everything but cannot export everything', async () => {
  const d = await seeded('rich-70.ged');
  const v = (await readTreeFor(d, editor))!;
  expect(v.can).not.toContain('export-everything');
  expect(v.can).toContain('import');
});
test('start is the configured person when they are visible, and the first person otherwise', async () => {
  const d = await seeded('sample.ged');
  process.env.FAMILY_START = 'I7';
  try { expect((await readTreeFor(d, owner))!.start).toBe('I7'); } finally { delete process.env.FAMILY_START; }
  expect((await readTreeFor(d, owner))!.start).toBe('I1');
});
