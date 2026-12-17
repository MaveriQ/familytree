import { sql, type Kysely, type Transaction } from 'kysely';
import type { Database } from '@/db/schema';
import type { Member } from '../access';

export type Tx = Transaction<Database>;
export interface ActionInfo { kind: 'import' | 'mark-deceased' | 'access'; summary: string; importId?: number }
/** The tree changed since the caller looked at it. */
export class StaleError extends Error {
  constructor() { super('The tree changed after you looked at it.'); this.name = 'StaleError'; }
}
export interface Guard {
  basedOn?: number;                    // the latest action id the caller saw
  check?: (tx: Tx) => Promise<void>;   // runs under the lock, before the action exists; may throw
}

export async function latestActionId(d: Kysely<Database> | Tx): Promise<number> {
  const r = await d.selectFrom('actions').select(({ fn }) => fn.max('id').as('id')).executeTakeFirst();
  return r?.id ?? 0;
}

/**
 * One all-or-nothing action. Order matters: lock, check the caller's view of the tree,
 * run the caller's check, and only then create the action, so the check never sees its own action.
 */
export async function withAction<T>(
  d: Kysely<Database>, member: Pick<Member, 'id'>, info: ActionInfo,
  fn: (tx: Tx, actionId: number) => Promise<T>, guard: Guard = {},
): Promise<T> {
  return d.transaction().execute(async (tx) => {
    await sql`select 1 from tree_info where id = 1 for update`.execute(tx);
    if (guard.basedOn !== undefined && (await latestActionId(tx)) !== guard.basedOn) throw new StaleError();
    await guard.check?.(tx);
    const { id } = await tx.insertInto('actions')
      .values({ member_id: member.id, kind: info.kind, summary: info.summary, import_id: info.importId ?? null })
      .returning('id').executeTakeFirstOrThrow();
    await sql`select set_config('familytree.action', ${String(id)}, true)`.execute(tx);
    const result = await fn(tx, id);
    const n = await tx.selectFrom('changes').select(({ fn }) => fn.countAll<number>().as('n')).where('action_id', '=', id).executeTakeFirstOrThrow();
    if (Number(n.n) === 0) await tx.deleteFrom('actions').where('id', '=', id).execute();
    return result;
  });
}

/** A consistent, read-only view: everything read in `fn` belongs to the same moment. */
export function readSnapshot<T>(d: Kysely<Database>, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return d.transaction().setIsolationLevel('repeatable read').setAccessMode('read only').execute(fn);
}
