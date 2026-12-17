import { sql, type Kysely } from 'kysely';
import type { Database } from '@/db/schema';
import { recordAction, type Tx } from './action';

/**
 * The one audited write path for the local owner command. It exists because the owner row being claimed is not an
 * active member, which `withAction` refuses on purpose for web requests. `plan` is the check: it runs under the tree
 * lock, validates the state it finds, and returns who the action is attributed to and what to write. It may throw.
 * Nothing in `src/app/**` may import this (ESLint).
 */
export async function withOperatorAction<T>(
  d: Kysely<Database>,
  plan: (tx: Tx) => Promise<{ actorId: string; summary: string; run: (tx: Tx, actionId: number) => Promise<T> }>,
): Promise<T> {
  return d.transaction().execute(async (tx) => {
    await sql`select 1 from tree_info where id = 1 for update`.execute(tx);
    const { actorId, summary, run } = await plan(tx);
    return recordAction(tx, actorId, { kind: 'access', summary }, run);
  });
}
