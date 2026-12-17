import { expect, test } from 'vitest';
import { resetE2eDatabase } from '../e2e/reset';
import { dump } from './reverse';
import { seeded, urlOf } from './helpers';

test('the e2e reset refuses any database but familytree_e2e, and leaves it untouched', async () => {
  const d = await seeded('sample.ged');
  const before = await dump(d);
  await expect(resetE2eDatabase(urlOf(d))).rejects.toThrow(/only familytree_e2e/);
  expect(await dump(d)).toEqual(before);
});
test('the e2e reset ignores DATABASE_URL', async () => {
  const d = await seeded('sample.ged');
  const before = await dump(d);
  const saved = { db: process.env.DATABASE_URL, e2e: process.env.E2E_DATABASE_URL };
  process.env.DATABASE_URL = urlOf(d);
  delete process.env.E2E_DATABASE_URL;
  try { await expect(resetE2eDatabase()).rejects.toThrow(/E2E_DATABASE_URL/); }
  finally { process.env.DATABASE_URL = saved.db; if (saved.e2e) process.env.E2E_DATABASE_URL = saved.e2e; }
  expect(await dump(d)).toEqual(before);
});
