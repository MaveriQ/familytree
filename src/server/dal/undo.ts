import { sql, type Kysely, type Selectable } from 'kysely';
import type { Database } from '@/db/schema';
import { equalValue, reverseFields, type UndoConflict } from '@/edit/reverse-fields';
import type { Member } from '../access';
import { AccessError, Forbidden } from '../errors';
import { latestActionId, NON_TREE_ACTIONS, readSnapshot, withAction, type Tx } from './action';
import { assertCan } from './tree';

const keys: Record<string, readonly string[]> = {
  people: ['id'], families: ['id'], family_partners: ['family_id', 'person_id'],
  family_children: ['family_id', 'person_id'], tree_info: ['id'], records: ['id'],
};
type Row = Record<string, unknown>;
type Change = { table: string; key: Row; before: Row | null; saved: Row | null };
type Reversal = Change & { current: Row | null; next: Row | null };

export function canReviewUndo(kind: string, owner = false) {
  return ['add', 'edit', 'remove', 'mark-deceased', 'undo'].includes(kind) ||
    (owner && (kind === 'import' || kind === 'merge'));
}

function allowed(member: Member) {
  assertCan(member, 'edit');
  if (member.revision === undefined) throw new Forbidden();
}

function requireId(target: number) {
  if (!Number.isSafeInteger(target) || target < 1) throw new AccessError('Choose a history entry.');
}

async function originalAction(tx: Tx, member: Member, target: number) {
  const found = await tx.selectFrom('actions').select(['id', 'kind', 'summary', 'undo_of']).where('id', '=', target).executeTakeFirst();
  if (!found || !canReviewUndo(found.kind, member.role === 'owner')) throw new AccessError('This action cannot be undone.');
  let root = found;
  while (root.kind === 'undo') {
    if (root.undo_of === null || root.undo_of >= root.id) throw new AccessError('This action has no reversible history.');
    root = await tx.selectFrom('actions').select(['id', 'kind', 'summary', 'undo_of']).where('id', '=', root.undo_of).executeTakeFirstOrThrow();
    if (!canReviewUndo(root.kind, member.role === 'owner')) throw new Forbidden();
  }
  const previouslyUndone = await tx.selectFrom('actions').select('id').where('undo_of', '=', target).executeTakeFirst();
  if (previouslyUndone) throw new AccessError('This action was already undone.');
  return found;
}

function changeKey(key: Row, table: string) {
  return sql.join(keys[table].map((column) => sql`${sql.ref(column)} = ${String(key[column])}`), sql` and `);
}

function groupHistory(rows: Selectable<Database['changes']>[]): Change[] {
  const groups = new Map<string, Change>();
  for (const row of rows) {
    if (!Object.hasOwn(keys, row.table_name)) throw new AccessError('This action contains changes that cannot be undone.');
    const id = JSON.stringify([row.table_name, ...keys[row.table_name].map((key) => row.row_key[key])]);
    const old = groups.get(id);
    groups.set(id, { table: row.table_name, key: row.row_key, before: old ? old.before : row.before, saved: row.after });
  }
  return [...groups.values()].filter((row) => !equalValue(row.before, row.saved)).reverse();
}

async function plan(tx: Tx, member: Member, target: number, chosen: ReadonlySet<string>) {
  const action = await originalAction(tx, member, target);
  const version = Number(await latestActionId(tx));
  const rows = await tx.selectFrom('changes').selectAll().where('action_id', '=', target).orderBy('id').execute();
  const grouped = groupHistory(rows);
  const conflicts: UndoConflict[] = [];
  const reversal: Reversal[] = [];
  const relationship = grouped.some(({ table, before, saved }) =>
    !before || !saved || table === 'family_children' || table === 'family_partners');
  const later = await tx.selectFrom('actions').innerJoin('members', 'actions.member_id', 'members.id')
    .select(['actions.id', 'actions.summary', 'members.name as author'])
    .where('actions.id', '>', target).where('actions.kind', 'not in', NON_TREE_ACTIONS)
    .orderBy('actions.id').limit(30).execute();
  let blocked = relationship && version !== target;
  for (const change of grouped) {
    const { key, before, saved, table } = change;
    const current = (await sql<{ row: Row }>`select to_jsonb(t) as row from ${sql.ref(table)} as t where ${changeKey(key, table)}`.execute(tx)).rows[0]?.row ?? null;
    let next: Row | null = current;
    if (relationship && !equalValue(saved, current) && !equalValue(before, current)) blocked = true;
    if (equalValue(saved, current)) next = before;
    else if (before && saved && current && !relationship) {
      const path = [table, ...keys[table].map((column) => String(key[column]))];
      next = reverseFields(before, saved, current, path, conflicts, chosen) as Row;
    }
    if (!equalValue(current, next)) reversal.push({ ...change, current, next });
  }
  return { summary: action.summary, version, blocked, conflicts, later, reversal };
}

async function apply(tx: Tx, steps: Reversal[]) {
  // Replay in reverse history order so deleted parent rows return before their links.
  for (const { table, key, current, next } of steps) {
    const ref = sql.ref(table);
    const where = changeKey(key, table);
    if (!next) {
      await sql`delete from ${ref} where ${where}`.execute(tx);
      continue;
    }
    const columns = Object.keys(next).map((column) => sql.ref(column));
    const fields = sql.join(columns);
    const values = sql`select ${fields} from jsonb_populate_record(null::${ref}, ${JSON.stringify(next)}::jsonb)`;
    if (!current) await sql`insert into ${ref} (${fields}) ${values}`.execute(tx);
    else await sql`update ${ref} set (${fields}) = (${values}) where ${where}`.execute(tx);
  }
}

export async function reviewUndo(db: Kysely<Database>, member: Member, target: number) {
  allowed(member);
  requireId(target);
  return readSnapshot(db, async (tx) => {
    const { reversal, ...review } = await plan(tx, member, target, new Set());
    return { ...review, affectedRows: reversal.length };
  });
}

export async function applyUndo(db: Kysely<Database>, member: Member, target: number, version: number, restore: string[]) {
  allowed(member);
  requireId(target);
  if (!Number.isSafeInteger(version) || version < target || !Array.isArray(restore) ||
      restore.length > 1000 || restore.some((entry) => typeof entry !== 'string' || entry.length > 600)) {
    throw new AccessError('Review this undo again before confirming.');
  }
  let reversal: Reversal[] = [];
  return withAction(db, member, { kind: 'undo', undoOf: target, summary: 'Undid change ' + target }, async (tx) => {
    await apply(tx, reversal);
  }, { basedOn: version, check: async (tx) => {
    const planned = await plan(tx, member, target, new Set(restore));
    if (planned.blocked) throw new AccessError('Later changes need to stay with these relationships. This action cannot be safely undone here.');
    const paths = new Set(planned.conflicts.map((conflict) => JSON.stringify(conflict.path)));
    if (restore.some((entry) => !paths.has(entry))) throw new AccessError('One of the choices no longer matches the review.');
    if (!planned.reversal.length) throw new AccessError('There are no changes to undo with these choices.');
    reversal = planned.reversal;
  } });
}

/** Existing internal callers can still request an exact reversal of the latest action. */
export async function undoLatest(db: Kysely<Database>, member: Member, target: number) {
  return applyUndo(db, member, target, target, []);
}
