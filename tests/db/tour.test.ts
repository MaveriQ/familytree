import { beforeEach, expect, test } from 'vitest';
import { setTourSeen } from '@/server/dal/tour';
import { readTreeFor } from '@/server/dal/tree';
import { Forbidden } from '@/server/errors';
import { editor, memberRow, owner, seeded, viewer } from './helpers';

let d: Awaited<ReturnType<typeof seeded>>;
beforeEach(async () => { d = await seeded('sample.ged'); });
const actions = async () => Number((await d.selectFrom('actions').select(({ fn }) => fn.countAll().as('n')).executeTakeFirstOrThrow()).n);

test('only an editor who has not seen the tour is shown it', async () => {
  expect((await readTreeFor(d, editor))!.showTour).toBe(true);
  expect((await readTreeFor(d, owner))!.showTour).toBe(false);
  expect((await readTreeFor(d, viewer))!.showTour).toBe(false);
});
test('seen and replay change no history and no revision', async () => {
  const before = await actions(), was = await memberRow(d, 'local-editor');
  await setTourSeen(d, editor, true);
  expect((await readTreeFor(d, editor))!.showTour).toBe(false);
  await setTourSeen(d, editor, false);
  expect((await readTreeFor(d, editor))!.showTour).toBe(true);
  expect((await memberRow(d, 'local-editor')).revision).toBe(was.revision);
  expect(await actions()).toBe(before);
});
test('owner and viewer cannot set it', async () => {
  await expect(setTourSeen(d, owner, true)).rejects.toThrow(Forbidden);
  await expect(setTourSeen(d, viewer, true)).rejects.toThrow(Forbidden);
});
test('a change to anything else still needs an action', async () => {
  await expect(d.updateTable('members').set({ tour_seen_at: new Date(), name: 'Changed' }).where('id', '=', 'local-editor').execute())
    .rejects.toThrow(/every change must belong to an action/);
});
