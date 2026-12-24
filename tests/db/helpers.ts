import { randomBytes } from 'node:crypto';
import { Client } from 'pg';
import { sql, type Kysely, type Selectable } from 'kysely';
import { readFileSync } from 'node:fs';
import { afterAll } from 'vitest';
import { parseGedcom } from '../../src/gedcom/parse';
import { toStored } from '../../src/gedcom/store';
import { emptyStored } from '../../src/gedcom/node';
import type { Member, Role } from '../../src/server/access';
import { migrate } from '../../src/db/migrations';
import { SubmittedForApproval, withAction } from '../../src/server/dal/action';
import { saveStored } from '../../src/server/dal/tree';
import { makeDb } from '../../src/db/client';
import type { Database, MemberStatus } from '../../src/db/schema';
import { adminUrl, urlFor } from './urls';

const made: { name: string; d: Kysely<Database> }[] = [];
const names = new WeakMap<object, string>();

/** A new, migrated, empty database for one test. Dropped when the test file ends. */
export async function freshDb(): Promise<Kysely<Database>> {
  const name = `t_${randomBytes(6).toString('hex')}`;
  const admin = new Client({ connectionString: adminUrl() });
  await admin.connect();
  await admin.query(`create database ${name} template familytree_test_template`);
  await admin.end();
  const d = makeDb(urlFor(name));
  made.push({ name, d });
  names.set(d, name);
  return d;
}
export const urlOf = (d: Kysely<Database>) => urlFor(names.get(d)!);

afterAll(async () => {
  const admin = new Client({ connectionString: adminUrl() });
  await admin.connect();
  for (const m of made.splice(0)) {
    await m.d.destroy();
    await admin.query(`drop database if exists ${m.name} with (force)`);
  }
  await admin.end();
});

export const owner: Member = { id: 'local-owner', name: 'Local owner', role: 'owner' };
export const editor: Member = { id: 'local-editor', name: 'Local editor', role: 'editor' };
export const viewer: Member = { id: 'local-viewer', name: 'Local viewer', role: 'viewer' };
export const EMPTY = emptyStored();

/** A fresh database holding this GEDCOM text, saved in one import action with the file's own ids. */
export async function seededText(text: string): Promise<Kysely<Database>> {
  const d = await freshDb();
  const { stored } = toStored(parseGedcom(text));
  await withAction(d, owner, { kind: 'import', summary: 'seed' }, (tx) => saveStored(tx, EMPTY, stored));
  return d;
}
export const seeded = (file: string) => seededText(readFileSync(`tests/fixtures/${file}`, 'utf8'));

/** One small action that changes one row, for tests about a tree that changed under a reviewer. */
export async function touchTree(d: Kysely<Database>, member: Member): Promise<void> {
  await withAction(d, member, { kind: 'import', summary: 'touch' }, async (tx) => {
    const p = await tx.selectFrom('people').select('id').orderBy('seq').limit(1).executeTakeFirstOrThrow();
    await tx.updateTable('people').set({ placeholder: true }).where('id', '=', p.id).execute();
  });
}

/** A new database with every migration applied but no test members: local-owner active with no account, the stand-ins removed. */
export async function migratedEmptyDb(): Promise<Kysely<Database>> {
  const name = `t_${randomBytes(6).toString('hex')}`;
  const admin = new Client({ connectionString: adminUrl() });
  await admin.connect();
  await admin.query(`create database ${name}`);
  await admin.end();
  const d = makeDb(urlFor(name));
  made.push({ name, d });
  names.set(d, name);
  await migrate(d);
  return d;
}

let memberCount = 0;
export interface AddedMember extends Member { userId: string | null; email: string }
/** One more member, added the way the app would (an access action, so it is in history). */
export async function addMember(d: Kysely<Database>, opts: {
  role: Role; status?: MemberStatus; name?: string; email?: string; userId?: string; expiresAt?: Date;
}): Promise<AddedMember> {
  const id = `m_${randomBytes(6).toString('hex')}`;
  const status = opts.status ?? 'active';
  const email = opts.email ?? `${id}@example.com`;
  const userId = status === 'active' ? (opts.userId ?? `test-${randomBytes(6).toString('hex')}`) : null;
  const name = opts.name ?? `Member ${++memberCount}`;
  await withAction(d, owner, { kind: 'access', summary: 'test member' }, (tx) => tx.insertInto('members').values({
    id, name, role: opts.role, email, status, clerk_user_id: userId,
    expires_at: status === 'invited' ? (opts.expiresAt ?? new Date(Date.now() + 14 * 86_400_000)) : null,
  }).execute());
  return { id, name, role: opts.role, userId, email };
}
export const memberRow = (d: Kysely<Database>, id: string): Promise<Selectable<Database['members']>> =>
  d.selectFrom('members').selectAll().where('id', '=', id).executeTakeFirstOrThrow();

/** A transaction that holds the tree lock until released, so a test can make another request queue behind it. */
export async function holdTreeLock(d: Kysely<Database>): Promise<{ release(): Promise<void> }> {
  const locked = deferred(), done = deferred();
  const tx = d.transaction().execute(async (t) => {
    await sql`select 1 from tree_info where id = 1 for update`.execute(t);
    locked.resolve();
    await done.promise;
  });
  await locked.promise;
  return { release: async () => { done.resolve(); await tx; } };
}

/**
 * Waits until the database reports at least n requests queued on a lock, never for a guessed time.
 * It asks over its own connection, so a test whose requests fill the pool can't starve it.
 */
export async function waitUntilBlocked(d: Kysely<Database>, n = 1): Promise<void> {
  const c = new Client({ connectionString: urlOf(d) });
  await c.connect();
  try {
    const until = Date.now() + 5000;
    for (;;) {
      const { rows } = await c.query(`select count(*)::int c from pg_stat_activity
        where datname = current_database() and wait_event_type = 'Lock' and state = 'active'`);
      if (rows[0].c >= n) return;
      if (Date.now() > until) throw new Error('nothing is waiting for a lock');
      await new Promise((r) => setTimeout(r, 10));
    }
  } finally { await c.end(); }
}

export function deferred<T = void>(): { promise: Promise<T>; resolve(v: T): void; reject(e: unknown): void } {
  let resolve!: (v: T) => void, reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

/** Each call waits until n callers have arrived, then lets them all go. */
export function barrier(n: number): () => Promise<void> {
  let arrived = 0; const all = deferred();
  return () => { if (++arrived >= n) all.resolve(); return all.promise; };
}

/** Approve a test editor's submission through the owner workflow. */
export async function approveSubmission(d: Kysely<Database>, submit: Promise<unknown>): Promise<number> {
  const { decideProposal } = await import('@/server/dal/approvals');
  try {
    await submit;
  } catch (error) {
    if (!(error instanceof SubmittedForApproval)) throw error;
    const outcome = await decideProposal(d, owner, error.proposalId, true, '');
    if (outcome !== 'approved') throw new Error(`Unexpected proposal outcome: ${outcome}`);
    const row = await d.selectFrom('change_proposals').select('action_id').where('id', '=', error.proposalId).executeTakeFirstOrThrow();
    return Number(row.action_id);
  }
  throw new Error('Expected an editor submission.');
}
