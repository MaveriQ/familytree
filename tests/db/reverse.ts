import { sql, type Kysely } from 'kysely';
import type { Database } from '../../src/db/schema';
import { withAction } from '../../src/server/dal/action';

const TABLES: Record<string, string[]> = {
  tree_info: ['id'], people: ['id'], families: ['id'], family_partners: ['family_id', 'person_id'],
  family_children: ['family_id', 'person_id'], records: ['id'],
};
const where = (t: string, key: Record<string, unknown>) =>
  sql.join(TABLES[t].map((c) => sql`${sql.ref(c)} = ${String(key[c])}`), sql` and `);

/** Applies an action's changes backwards. Not undo (that is Plan 4): it proves history holds enough to undo. */
export async function reverseAction(d: Kysely<Database>, actionId: number): Promise<void> {
  await withAction(d, { id: 'local-owner', role: 'owner' }, { kind: 'import', summary: `reverse ${actionId}` }, async (tx) => {
    const rows = await tx.selectFrom('changes').selectAll().where('action_id', '=', actionId).orderBy('id', 'desc').execute();
    for (const c of rows) {
      const t = sql.ref(c.table_name);
      if (c.before === null) {
        await sql`delete from ${t} where ${where(c.table_name, c.row_key)}`.execute(tx);
      } else if (c.after === null) {
        await sql`insert into ${t} select * from jsonb_populate_record(null::${sql.raw(c.table_name)}, ${JSON.stringify(c.before)}::jsonb)`.execute(tx);
      } else {
        const cols = Object.keys(c.before);
        await sql`update ${t} set (${sql.join(cols.map((k) => sql.ref(k)))}) = (select ${sql.join(cols.map((k) => sql.ref(k)))} from jsonb_populate_record(null::${sql.raw(c.table_name)}, ${JSON.stringify(c.before)}::jsonb)) where ${where(c.table_name, c.row_key)}`.execute(tx);
      }
    }
  });
}

/** Every tree table's rows, sorted, without `seq`. */
export async function dump(d: Kysely<Database>) {
  const out: Record<string, unknown[]> = {};
  for (const [t, key] of Object.entries(TABLES)) {
    const r = await sql<Record<string, unknown>>`select * from ${sql.ref(t)} order by ${sql.join(key.map((k) => sql.ref(k)))}`.execute(d);
    out[t] = r.rows.map(({ seq: _seq, ...rest }) => rest);
  }
  return out;
}
