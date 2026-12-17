import { spawnSync } from 'node:child_process';
import { expect, test } from 'vitest';
import { sql } from 'kysely';
import { migratedEmptyDb, memberRow, urlOf } from './helpers';
import { acceptInvitation } from '@/server/dal/members';

const run = (d: Awaited<ReturnType<typeof migratedEmptyDb>>, ...args: string[]) =>
  spawnSync('npx', ['tsx', 'scripts/claim-owner.ts', '--name', 'Alex Example', ...args], { env: { ...process.env, DATABASE_URL: urlOf(d) }, encoding: 'utf8' });

test('a dry run changes nothing and says what to do first', async () => {
  const d = await migratedEmptyDb();
  const r = run(d, '--email', 'alex@example.com');
  expect(r.status).toBe(0);
  expect(r.stdout).toContain('First invite alex@example.com (or create that account) in your Clerk dashboard');
  expect(await memberRow(d, 'local-owner')).toMatchObject({ status: 'active', email: null });
});
test('--confirm claims, a typo is corrected, an expired claim is renewed, and an accepted claim is refused', async () => {
  const d = await migratedEmptyDb();
  const first = run(d, '--email', 'alex@exmaple.com', '--confirm');
  expect(first.status).toBe(0);
  expect(first.stdout).toContain('Join the family tree');
  expect(run(d, '--email', 'alex@example.com', '--confirm').status).toBe(0);
  expect(await memberRow(d, 'local-owner')).toMatchObject({ email: 'alex@example.com', status: 'invited', revision: 2 });
  await sql`alter table members disable trigger user`.execute(d);      // test-only: move the clock past expiry
  await sql`update members set expires_at = now() - interval '1 day' where id = 'local-owner'`.execute(d);
  await sql`alter table members enable trigger user`.execute(d);
  expect(run(d, '--email', 'alex@example.com', '--confirm').status).toBe(0);
  const m = await memberRow(d, 'local-owner');
  expect(m.expires_at!.getTime()).toBeGreaterThan(Date.now());
  await acceptInvitation(d, 'user_alex', ['alex@example.com'], { id: 'local-owner', revision: m.revision! });
  const refused = run(d, '--email', 'other@example.com', '--confirm');
  expect(refused.status).toBe(1);
  expect(refused.stderr + refused.stdout).toContain('The owner has already been claimed. Use the Members page instead.');
  expect(await memberRow(d, 'local-owner')).toMatchObject({ email: 'alex@example.com', clerk_user_id: 'user_alex' });
});
