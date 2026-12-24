import { expect, test } from 'vitest';
import { detailsFor, patchDetail } from '@/server/dal/editor';
import { listHistory, personHistory } from '@/server/dal/history';
import { approveSubmission, editor, seeded } from './helpers';

const actor = { ...editor, revision: 0 };

test('an edit to a person says who, under the name they had after that edit', async () => {
  const d = await seeded('sample.ged');
  const rename = async (value: string) => {
    const details = (await detailsFor(d, actor, 'I1'))!;
    await approveSubmission(d, patchDetail(d, actor, 'I1', undefined, details.token!, { tag: 'NAME', index: details.rows.find((r) => r.tag === 'NAME')!.index, value }));
  };
  await rename('First Example');
  await rename('Second Example');
  const edits = ['Edited family tree details for Second Example', 'Edited family tree details for First Example'];
  expect((await listHistory(d, editor)).slice(0, 2).map((r) => r.summary)).toEqual(edits);
  expect((await personHistory(d, editor, 'I1')).slice(0, 2).map((r) => r.summary)).toEqual(edits);
});

test("an edit to a couple's details names both", async () => {
  const d = await seeded('sample.ged');
  const family = (await d.selectFrom('family_partners').select('family_id').where('person_id', '=', 'I1').executeTakeFirstOrThrow()).family_id;
  const details = (await detailsFor(d, actor, 'I1', family))!;
  await approveSubmission(d, patchDetail(d, actor, 'I1', family, details.token!, { tag: 'MARR', index: -1, date: '1950', place: '' } as never));
  expect((await listHistory(d, editor))[0].summary).toBe('Edited family tree details for Omar Aziz and Huda Aziz');
});
