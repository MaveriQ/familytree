import { sql, type Selectable } from 'kysely';
import type { Database } from '@/db/schema';
import { equalValue, reverseFields } from '@/edit/reverse-fields';
import type { Tx } from './action';

type Row = Record<string, unknown>;
export type Delta = { table: string; key: Row; before: Row | null; after: Row | null };
const object = (v: unknown): v is Row => !!v && typeof v === 'object' && !Array.isArray(v);

export async function actionDelta(tx: Tx, id: number) {
  const changes = await tx.selectFrom('changes').selectAll().where('action_id', '=', id).orderBy('id').execute();
  return group(changes);
}

function group(changes: Selectable<Database['changes']>[]) {
  const rows = new Map<string, Delta>();
  for (const change of changes) {
    const key = JSON.stringify([change.table_name, change.row_key]);
    const previous = rows.get(key);
    rows.set(key, { table: change.table_name, key: change.row_key,
      before: previous ? previous.before : change.before, after: change.after });
  }
  return [...rows.values()].filter((row) => !equalValue(row.before, row.after));
}

function keyed(values: unknown[]): Row | undefined {
  const result: Row = Object.create(null);
  for (const entry of values) {
    if (!object(entry)) return;
    const tag = object(entry.node) ? entry.node.tag : entry.tag;
    if (typeof tag !== 'string' || Object.hasOwn(result, tag)) return;
    result[tag] = entry;
  }
  return result;
}

type Field = { path: string; before: unknown; after: unknown };

function fields(before: unknown, after: unknown, path: string[], out: Field[]) {
  if (equalValue(before, after)) return;
  if (Array.isArray(before) || Array.isArray(after)) {
    const left = before === undefined ? {} : Array.isArray(before) ? keyed(before) : undefined;
    const right = after === undefined ? {} : Array.isArray(after) ? keyed(after) : undefined;
    if (left && right) {
      const shared = (a: Row, b: Row) => Object.keys(a).filter((key) => Object.hasOwn(b, key));
      if (!equalValue(shared(left, right), shared(right, left))) {
        out.push({ path: JSON.stringify([...path, '@order']), before: Object.keys(left), after: Object.keys(right) });
      }
      fields(left, right, [...path, '@items'], out);
      return;
    }
  }
  if ((before === undefined || object(before)) && (after === undefined || object(after))) {
    if (path[path.length - 2] === '@items' && (before === undefined || after === undefined)) {
      out.push({ path: JSON.stringify([...path, '@exists']),
        before: before === undefined ? undefined : true, after: after === undefined ? undefined : true });
    }
    for (const key of new Set([...Object.keys(before ?? {}), ...Object.keys(after ?? {})])) {
      fields(before?.[key], after?.[key], [...path, key], out);
    }
    return;
  }
  out.push({ path: JSON.stringify(path), before, after });
}

export function changedFields(patch: Delta[]) {
  const result: Field[] = [];
  for (const { table, key, before, after } of patch) {
    const path = [table, ...Object.keys(key).sort().map((name) => String(key[name]))];
    const clean = (row: Row | null) => row ? Object.fromEntries(Object.entries(row).filter(([column]) =>
      !['seq', 'position', 'deleted_at'].includes(column))) : undefined;
    fields(clean(before), clean(after), path, result);
  }
  return result;
}

export async function origins(tx: Tx, changed: Field[]) {
  if (!changed.length) return new Map<string, Selectable<Database['contribution_origins']>>();
  const result = new Map<string, Selectable<Database['contribution_origins']>>();
  for (let offset = 0; offset < changed.length; offset += 500) {
    const rows = await tx.selectFrom('contribution_origins').selectAll()
      .where('path', 'in', changed.slice(offset, offset + 500).map(({ path }) => path)).execute();
    for (const row of rows) result.set(row.path, row);
  }
  return result;
}

export async function isOwnChange(tx: Tx, actor: string, changed: Field[]) {
  const parents = changed.flatMap(({ path, before }) => {
    if (before !== undefined) return [];
    const parts = JSON.parse(path) as string[];
    const first = parts.indexOf('@items');
    if (first < 0 || parts.length <= first + 2) return [];
    const key = JSON.stringify([...parts.slice(0, first + 2), '@exists']);
    return [{ path: key, before: undefined, after: true }];
  });
  // The person or family a fact belongs to: whoever added it may go on adding facts to it.
  const recordOf = (path: string) => {
    const [table, id, column, items] = JSON.parse(path) as string[];
    return (table === 'people' || table === 'families') && column === 'units' && (items === '@items' || items === undefined)
      ? JSON.stringify([table, id, 'id']) : undefined;
  };
  // With two facts of one kind the list is compared whole. It only adds when every earlier entry is still there, in order.
  const onlyAdds = (before: unknown, after: unknown) => {
    if (!Array.isArray(before) || !Array.isArray(after)) return false;
    let next = 0;
    return before.every((entry) => {
      while (next < after.length && !equalValue(entry, after[next])) next++;
      return next++ < after.length;
    });
  };
  const records = changed.flatMap(({ path, before }) => {
    const record = before === undefined || Array.isArray(before) ? recordOf(path) : undefined;
    return record ? [{ path: record, before: undefined, after: true }] : [];
  });
  const prior = await origins(tx, [...changed, ...parents, ...records]);
  const newContainers = new Set(changed.filter(({ before }) => before === undefined).map(({ path }) => path));
  return changed.every(({ path, before, after }) => {
    const record = recordOf(path);
    const ownRecord = !!record && prior.get(record)?.creator === actor;
    if (before !== undefined) return (ownRecord && onlyAdds(before, after)) || prior.get(path)?.creator === actor;
    if (ownRecord) return true;
    const parts = JSON.parse(path) as string[];
    const first = parts.indexOf('@items');
    if (first < 0 || parts.length <= first + 2) return false;
    const parent = JSON.stringify([...parts.slice(0, first + 2), '@exists']);
    return !newContainers.has(parent) && prior.get(parent)?.creator === actor;
  });
}

export async function trackContributions(tx: Tx, actor: string, id: number, patch: Delta[], restoring = false) {
  const changed = changedFields(patch);
  const previous = await origins(tx, changed);
  for (const { path, before, after } of changed) {
    if (Array.isArray(before) || Array.isArray(after)) {
      const descendants = path.slice(0, -1) + ',"@items",';
      await tx.updateTable('contribution_origins').set({ creator: null, changed_at: id })
        .where(sql<boolean>`starts_with(path, ${descendants})`).execute();
    }
    const old = previous.get(path);
    const creator = Array.isArray(after) ? null : before === undefined && after !== undefined
      ? restoring ? old?.creator ?? null : actor
      : old?.creator ?? null;
    await tx.insertInto('contribution_origins').values({ path, creator, changed_at: id })
      .onConflict((oc) => oc.column('path').doUpdateSet({ creator, changed_at: id })).execute();
  }
}

const tables = new Set(['people', 'families', 'records', 'family_partners', 'family_children', 'tree_info']);
function where(key: Row) {
  return sql.join(Object.entries(key).map(([column, value]) => sql`${sql.ref(column)}::text = ${String(value)}`), sql` and `);
}

export async function liveRow(tx: Pick<Tx, 'getExecutor'>, row: Delta) {
  if (!tables.has(row.table)) throw new Error('Unexpected proposal table.');
  const table = sql.ref(row.table);
  return (await sql<{ data: Row }>`select to_jsonb(t) as data from ${table} t where ${where(row.key)}`.execute(tx)).rows[0]?.data ?? null;
}

export async function rebaseDelta(tx: Tx, patch: Delta[]) {
  const rebased: Delta[] = [];
  for (const row of patch) {
    const current = await liveRow(tx, row);
    const conflicts: Parameters<typeof reverseFields>[4] = [];
    const after = reverseFields(row.after, row.before, current, [], conflicts, new Set()) as Row | null;
    if (conflicts.length || (row.before === null && current !== null)) return null;
    if (!equalValue(current, after)) rebased.push({ ...row, before: current, after });
  }
  return rebased;
}

export async function writeDelta(tx: Tx, patch: Delta[]) {
  for (const row of patch) {
    const table = sql.ref(row.table);
    if (!row.after) {
      await sql`delete from ${table} where ${where(row.key)}`.execute(tx);
      continue;
    }
    const columns = sql.join(Object.keys(row.after).map((name) => sql.ref(name)));
    const values = sql`select ${columns} from jsonb_populate_record(null::${table}, ${JSON.stringify(row.after)}::jsonb)`;
    if (row.before) await sql`update ${table} set (${columns}) = (${values}) where ${where(row.key)}`.execute(tx);
    else await sql`insert into ${table} (${columns}) ${values}`.execute(tx);
  }
}
