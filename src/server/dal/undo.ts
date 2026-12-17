import { sql, type Kysely } from 'kysely';
import type { Database } from '@/db/schema';
import type { Member } from '../access';
import { AccessError, Forbidden } from '../errors';
import { latestActionId, withAction } from './action';
import { assertCan } from './tree';

const keys: Record<string, readonly string[]> = {
  people: ['id'], families: ['id'], family_partners: ['family_id', 'person_id'],
  family_children: ['family_id', 'person_id'], tree_info: ['id'], records: ['id'],
};
export function canReverseLatest(kind: string, owner = false) {
  return kind === 'add' || kind === 'edit' || kind === 'remove' || (kind === 'merge' && owner);
}

/** Reverse a supported action only while it remains the most recent tree write. */
export async function undoLatest(db: Kysely<Database>, member: Member, target: number) {
  assertCan(member, 'edit');
  if (member.revision === undefined) throw new Forbidden();
  if (!Number.isSafeInteger(target) || target < 1) throw new AccessError('Choose a history entry.');
  await withAction(db, member, { kind: 'undo', summary: 'Undid change ' + target }, async (tx) => {
    const rows = await tx.selectFrom('changes').selectAll().where('action_id', '=', target).orderBy('id', 'desc').execute();
    if (!rows.length) throw new AccessError('There are no changes to undo.');
    for (const change of rows) {
      const table = change.table_name;
      if (!Object.hasOwn(keys, table)) throw new AccessError('This change needs a detailed undo review.');
      const ref = sql.ref(table);
      const key = sql.join(keys[table].map((column) => sql`${sql.ref(column)} = ${String(change.row_key[column])}`), sql` and `);
      const before = change.before;
      const after = change.after;
      const matches = after ? sql`to_jsonb(current_row) = ${JSON.stringify(after)}::jsonb` : sql`false`;
      if (!before && after) {
        const result = await sql`delete from ${ref} as current_row where ${key} and ${matches}`.execute(tx);
        if (Number(result.numAffectedRows) !== 1) throw new AccessError('The current values no longer match this history entry.');
      } else if (before && after) {
        const columns = Object.keys(before).map((column) => sql.ref(column));
        const result = await sql`update ${ref} as current_row set (${sql.join(columns)}) =
          (select ${sql.join(columns)} from jsonb_populate_record(null::${ref}, ${JSON.stringify(before)}::jsonb))
          where ${key} and ${matches}`.execute(tx);
        if (Number(result.numAffectedRows) !== 1) throw new AccessError('The current values no longer match this history entry.');
      } else if (before && !after) {
        const columns = Object.keys(before).map((column) => sql.ref(column));
        await sql`insert into ${ref} (${sql.join(columns)}) select ${sql.join(columns)}
          from jsonb_populate_record(null::${ref}, ${JSON.stringify(before)}::jsonb)`.execute(tx);
      } else {
        throw new AccessError('Restoring this record needs a detailed undo review.');
      }
    }
  }, {
    check: async (tx) => {
      if (Number(await latestActionId(tx)) !== target) throw new AccessError('A later tree change needs to be reviewed first.');
      const action = await tx.selectFrom('actions').select('kind').where('id', '=', target).executeTakeFirst();
      if (!action || !canReverseLatest(action.kind, member.role === 'owner')) throw new AccessError('This action needs a detailed undo review.');
    },
  });
}
