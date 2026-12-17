import { Client } from 'pg';
import { makeDb } from '../../src/db/client';
import { migrate } from '../../src/db/migrations';
import { activateTestMembers } from './test-members';
import { adminUrl, templateUrl } from './urls';

export default async function setup() {
  const admin = new Client({ connectionString: adminUrl() });
  try {
    await admin.connect();
  } catch {
    throw new Error('Start the database with `npm run db:up`, then run the tests again.');
  }
  await admin.query('drop database if exists familytree_test_template with (force)');
  await admin.query('create database familytree_test_template');
  await admin.end();
  const d = makeDb(templateUrl());
  await migrate(d);
  await activateTestMembers(d);
  await d.destroy();
}
