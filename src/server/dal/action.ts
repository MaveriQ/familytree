import { createHash } from 'node:crypto';
import { actionDelta, changedFields, isOwnChange, trackContributions } from './contributions';
import { sql, type Kysely, type Transaction } from 'kysely';
import type { Database } from '@/db/schema';
import type { Member } from '../access';
import { AccessError, Forbidden } from '../errors';

export type Tx = Transaction<Database>;
export interface ActionInfo { kind: 'export' | 'import' | 'mark-deceased' | 'access' | 'edit' | 'add' | 'undo' | 'merge' | 'remove'; summary: string | (() => string); informationSource?: string; proposalNote?: string; importId?: number; undoOf?: number; keepEmpty?: boolean }
/** The tree changed since the caller looked at it. */
export class StaleError extends Error {
  constructor() { super('The tree changed after you looked at it.'); this.name = 'StaleError'; }
}
export class SubmittedForApproval extends Error {
  constructor(readonly proposalId: number) {
    super('Submitted for owner approval.');
  }
}

const reviewable = new Set(['edit', 'add', 'remove', 'undo', 'mark-deceased']);
const treeKinds = new Set([...reviewable, 'import', 'merge']);

export interface Guard {
  proposalRequest?: { id: string; content: string };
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
  const result = await d.transaction().execute(async (tx) => {
    await lockTree(tx);
    if (!guard.joining) await assertActive(tx, member);
    const requestFingerprint = guard.proposalRequest
      ? createHash('sha256').update(JSON.stringify(guard.proposalRequest)).digest('hex') : undefined;
    if (requestFingerprint && member.role === 'editor') {
      const pending = await tx.selectFrom('change_proposals').select('id')
        .where('member_id', '=', member.id).where('revision', '=', member.revision ?? 0)
        .where('fingerprint', '=', requestFingerprint).executeTakeFirst();
      if (pending) return { proposalId: Number(pending.id) };
    }
    if (guard.basedOn !== undefined && (await latestActionId(tx)) !== guard.basedOn) throw new StaleError();
    await guard.check?.(tx);
    if (!treeKinds.has(info.kind)) return { value: await recordAction(tx, member.id, info, fn) };

    const needsReview = member.role === 'editor' && reviewable.has(info.kind);
    const baseline = needsReview ? await latestActionId(tx) : 0;
    if (needsReview) await sql`savepoint candidate_change`.execute(tx);
    let proposal: { patch: Awaited<ReturnType<typeof actionDelta>>; summary: string } | undefined;
    const value = await recordAction(tx, member.id, info, async (locked, id) => {
      const output = await fn(locked, id);
      const patch = await actionDelta(locked, id);
      const changed = changedFields(patch);
      const newRelative = info.kind === 'add' && patch.some((row) => row.table === 'people' && !row.before) &&
        patch.every((row) => !row.before);
      const own = needsReview && await isOwnChange(locked, member.id, patch, info.kind === 'add');
      if (needsReview && changed.length && !newRelative && !own) {
        const action = await locked.selectFrom('actions').select('summary').where('id', '=', id).executeTakeFirstOrThrow();
        proposal = { patch, summary: action.summary };
      } else if (patch.length) {
        await trackContributions(locked, member.id, id, patch, info.kind === 'undo');
      }
      return output;
    });
    if (!proposal) {
      if (needsReview) await sql`release savepoint candidate_change`.execute(tx);
      return { value };
    }
    await sql`rollback to savepoint candidate_change`.execute(tx);
    await sql`release savepoint candidate_change`.execute(tx);
    const patch = JSON.stringify(proposal.patch);
    const source = informationSource(info.informationSource) ?? null;
    const note = informationSource(info.proposalNote) ?? null;
    const fingerprint = requestFingerprint ?? createHash('sha256').update(JSON.stringify([info.kind, baseline, source, note, proposal.patch])).digest('hex');
    const existing = await tx.selectFrom('change_proposals').select('id').where('member_id', '=', member.id)
      .where('revision', '=', member.revision ?? 0).where('fingerprint', '=', fingerprint).where('status', '=', 'pending').executeTakeFirst();
    const pending = existing ?? await tx.insertInto('change_proposals').values({
      member_id: member.id, revision: member.revision ?? 0, kind: info.kind, summary: proposal.summary, source, note,
      undo_of: info.undoOf ?? null, baseline, patch, fingerprint,
    }).returning('id').executeTakeFirstOrThrow();
    return { proposalId: Number(pending.id) };
  });
  if ('proposalId' in result && result.proposalId !== undefined) throw new SubmittedForApproval(result.proposalId);
  return result.value as T;
}

/** A consistent, read-only view: everything read in `fn` belongs to the same moment. */
export function readSnapshot<T>(d: Kysely<Database>, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return d.transaction().setIsolationLevel('repeatable read').setAccessMode('read only').execute(fn);
}
