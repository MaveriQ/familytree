import { afterEach, expect, test, vi } from 'vitest';
import { Migrator } from 'kysely/migration';
import { closeDb } from '@/db/client';
import { migrate, migrations } from '@/db/migrations';
import { saveRelative } from '@/app/editor/actions';
import { db } from '@/db/client';
import { latestActionId } from '@/server/dal/action';
import { loadStored } from '@/server/dal/tree';
import { signInAs } from '../server/sign-in';
import { activateTestMembers } from './test-members';
import { plan2Db } from './plan2-db';

vi.mock('@/server/auth/identity');

const originalUrl = process.env.DATABASE_URL;
afterEach(async () => {
  await closeDb();
  if (originalUrl === undefined) delete process.env.DATABASE_URL;
  else process.env.DATABASE_URL = originalUrl;
});

test('an existing tree reports a missing editor migration and can add a sibling after upgrade', async () => {
  const { url } = await plan2Db();
  process.env.DATABASE_URL = url;
  const d = db();
  const migrator = new Migrator({ db: d, provider: { getMigrations: async () => ({
    '0001_tree': migrations['0001_tree'], '0002_access': migrations['0002_access'],
  }) } });
  const result = await migrator.migrateToLatest();
  expect(result.error).toBeUndefined();
  await activateTestMembers(d);
  signInAs('test-owner');
  const tree = await loadStored(d);
  const version = await latestActionId(d);
  const input = { anchor: 'I3', relation: 'sibling' as const, name: 'Sibling Example',
    requestId: '0ddec2c3-0170-4d57-b15c-85959796d7e3' };

  const failure = await saveRelative(input, version);
  expect(failure).toMatchObject({ ok: false, error: expect.stringContaining('npm run db:migrate') });
  expect(await loadStored(d)).toEqual(tree);

  await migrate(d);
  expect(await loadStored(d)).toEqual(tree);
  const saved = await saveRelative(input, version);
  expect(saved.ok).toBe(true);
  if (!saved.ok) throw new Error(saved.error);
  const family = (await loadStored(d)).families.find((f) => f.id === 'F1')!;
  expect(family.children).toEqual(expect.arrayContaining([
    expect.objectContaining({ personId: 'I3', link: 'birth' }),
    expect.objectContaining({ personId: saved.value, link: 'birth' }),
  ]));
});
