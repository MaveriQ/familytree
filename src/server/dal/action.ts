import { sql, type Kysely, type Transaction } from 'kysely';
import type { Database } from '@/db/schema';
import type { Member } from '../access';
import { AccessError, Forbidden } from '../errors';

export type Tx = Transaction<Database>;
export interface ActionInfo { kind: 'export' | 'import' | 'mark-deceased' | 'access' | 'edit' | 'add' | 'undo' | 'merge' | 'remove'; summary: string | (() => string); informationSource?: string; importId?: number; undoOf?: number; keepEmpty?: boolean }
/** The tree changed since the caller looked at it. */
export class StaleError extends Error {
  constructor() { super('The tree changed after you looked at it.'); this.name = 'StaleError'; }
}
export interface Guard {
  basedOn?: number;                    // the latest action id the caller saw
  check?: (tx: Tx) => Promise<void>;   // runs under the lock, before the action exists; may throw
  /** Skips the "is this member active" check, for accepting an invitation only: the joiner is still `invited`. `check` must verify that row. */
  joining?: true;
}

export const NON_TREE_ACTIONS = ['access', 'export', 'import-no-change'] as const;

/** Audit-only actions never make a review or a list out of date. */
export async function latestActionId(d: Kysely<Database> | Tx): Promise<number> {
  const r = await d.selectFrom('actions').select(({ fn }) => fn.max('id').as('id')).where('kind', 'not in', NON_TREE_ACTIONS).executeTakeFirst();
  return r?.id ?? 0;
}

const lockTree = (tx: Tx) => sql`select 1 from tree_info where id = 1 for update`.execute(tx);

/** The member is still active, with the role the request was made under. Read under the lock, so it can't change before the write. */
async function assertActive(tx: Tx, member: Pick<Member, 'id' | 'role' | 'revision'>): Promise<void> {
  const row = await tx.selectFrom('members').select(['role', 'status', 'revision']).where('id', '=', member.id).executeTakeFirst();
  if (!row || row.status !== 'active' || row.role !== member.role) throw new Forbidden();
  // The same row can be handed to a different account (recovery), and a role can be re-granted: the revision tells those apart.
  if (member.revision !== undefined && (row.revision ?? 0) !== member.revision) throw new Forbidden();
}

/**
 * One transaction under the tree lock, for a write by this member that needs no history entry (a pending upload).
 * The member's role and status are read again after the lock is taken, so a removal or demotion that has committed is never missed.
 */
export function withMemberLock<T>(d: Kysely<Database>, member: Pick<Member, 'id' | 'role' | 'revision'>, fn: (tx: Tx) => Promise<T>, opts: { joining?: true } = {}): Promise<T> {
  return d.transaction().execute(async (tx) => {
    await lockTree(tx);
    if (!opts.joining) await assertActive(tx, member);
    return fn(tx);
  });
}

export function informationSource(value: unknown): string | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'string' || value.length > 400 || Array.from(value).some((char) => char < ' ' || char === '\x7f')) {
    throw new AccessError('Enter the information source on one line, up to 400 characters.');
  }
  return value.trim() || undefined;
}

/** Creates the action, runs the writes under it, and drops the action again if nothing changed. Shared by `withAction` and the operator path. */
export async function recordAction<T>(tx: Tx, actorId: string, info: ActionInfo, fn: (tx: Tx, actionId: number) => Promise<T>): Promise<T> {
  const summary = typeof info.summary === 'function' ? info.summary() : info.summary;
  const source = informationSource(info.informationSource);
  const { id } = await tx.insertInto('actions')
    .values({ member_id: actorId, kind: info.kind, summary, import_id: info.importId ?? null, undo_of: info.undoOf ?? null,
      ...(source === undefined ? {} : { information_source: source }) })
    .returning('id').executeTakeFirstOrThrow();
  await sql`select set_config('familytree.action', ${String(id)}, true)`.execute(tx);
  const result = await fn(tx, id);
  if (info.keepEmpty) return result;
  const n = await tx.selectFrom('changes').select(({ fn }) => fn.countAll<number>().as('n')).where('action_id', '=', id).executeTakeFirstOrThrow();
  if (Number(n.n) === 0) await tx.deleteFrom('actions').where('id', '=', id).execute();
  return result;
}

/**
 * One all-or-nothing action. Order matters: lock, check the acting member is still who the request thought,
 * check the caller's view of the tree, run the caller's check, and only then create the action, so the check never sees its own action.
 */
export async function withAction<T>(
  d: Kysely<Database>, member: Pick<Member, 'id' | 'role' | 'revision'>, info: ActionInfo,
  fn: (tx: Tx, actionId: number) => Promise<T>, guard: Guard = {},
): Promise<T> {
  return d.transaction().execute(async (tx) => {
    await lockTree(tx);
    if (!guard.joining) await assertActive(tx, member);
    if (guard.basedOn !== undefined && (await latestActionId(tx)) !== guard.basedOn) throw new StaleError();
    await guard.check?.(tx);
    return recordAction(tx, member.id, info, fn);
  });
}

/** A consistent, read-only view: everything read in `fn` belongs to the same moment. */
export function readSnapshot<T>(d: Kysely<Database>, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return d.transaction().setIsolationLevel('repeatable read').setAccessMode('read only').execute(fn);
}
