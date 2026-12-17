import { Client } from 'pg';
import { makeDb } from '../../src/db/client';
import { migrate } from '../../src/db/migrations';
import { E2E_DB, resetE2eDatabase } from './reset';
import { assertE2eConnection, assertE2eUrl } from './target';

export default async function globalSetup(): Promise<void> {
  const url = process.env.E2E_DATABASE_URL;
  if (!url) throw new Error('E2E_DATABASE_URL is not set.');
  assertE2eUrl(url);   // before any connection, so a wrong target is never created in, migrated or touched
  const admin = new Client({ connectionString: Object.assign(new URL(url), { pathname: '/postgres' }).toString() });
  try {
    await admin.connect();
  } catch {
    throw new Error('Start the database with `npm run db:up` before running the browser tests.');
  }
  const has = await admin.query('select 1 from pg_database where datname = $1', [E2E_DB]);
  if (has.rowCount === 0) await admin.query(`create database ${E2E_DB}`);
  await admin.end();
  const d = makeDb(url);
  await assertE2eConnection(d);
  await migrate(d);
  await d.destroy();
  await resetE2eDatabase(url);
}
