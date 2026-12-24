import { createHash } from 'node:crypto';
import { sql, type Selectable } from 'kysely';
import type { Database } from '@/db/schema';
import { canonical, equalValue, reverseFields } from '@/edit/reverse-fields';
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

/*
 * Who entered what is remembered twice. By field (`…/@items/BIRT/…`), which works while a list holds one entry of each kind, and
 * by whole entry (`…/@entry/<hash of its content>`), which works however many there are. An entry has a creator only while all
 * of its content is that one person's.
 */
type Entry = { node?: { tag?: string } };
const unitsOf = (row: Row | null) => (Array.isArray(row?.units) ? row.units as Entry[] : []);
const tagOf = (entry: Entry) => entry.node?.tag ?? '';
const entryPath = (table: string, id: unknown, entry: Entry) =>
  JSON.stringify([table, String(id), '@entry', createHash('sha256').update(canonical(entry) ?? '').digest('hex')]);
const holdsEntries = (table: string) => table === 'people' || table === 'families';

/** The entries of `from` that `other` does not have, counting repeats. */
function without(from: Entry[], other: Entry[]) {
  const left = other.map((entry) => canonical(entry));
  return from.filter((entry) => {
    const at = left.indexOf(canonical(entry));
    if (at < 0) return true;
    left.splice(at, 1);
    return false;
  });
}

const linkTables = new Set(['families', 'family_partners', 'family_children']);

/**
 * Whether everything this changes was entered by `actor`, and everything it adds goes on something of theirs.
 * `adding` is true for adding a relative, the one kind of change in which they may make new family links.
 */
export async function isOwnChange(tx: Tx, actor: string, patch: Delta[], adding: boolean) {
  const changed = changedFields(patch);
  const parents = changed.flatMap(({ path, before }) => {
    if (before !== undefined) return [];
    const parts = JSON.parse(path) as string[];
    const first = parts.indexOf('@items');
    if (first < 0 || parts.length <= first + 2) return [];
    const key = JSON.stringify([...parts.slice(0, first + 2), '@exists']);
    return [{ path: key, before: undefined, after: true }];
  });

  // A person is theirs if they added them; a couple's record only if they added it and everyone in the couple.
  const records = new Map<string, string[]>();
  for (const { table, key } of patch) {
    if (!holdsEntries(table)) continue;
    const id = String(key.id);
    const needed = [JSON.stringify([table, id, 'id'])];
    if (table === 'families') {
      const partners = await tx.selectFrom('family_partners').select('person_id').where('family_id', '=', id).execute();
      needed.push(...partners.map(({ person_id }) => JSON.stringify(['people', person_id, 'id'])));
    }
    records.set(JSON.stringify([table, id]), needed);
  }
  // New links between people they added: the couple's record is new or theirs, and everyone in the family is theirs.
  const links: { fields: Field[]; needed: string[] }[] = [];
  for (const row of adding ? patch : []) {
    if (row.before || !linkTables.has(row.table)) continue;
    const family = String(row.table === 'families' ? row.key.id : row.key.family_id);
    const { rows } = await sql<{ id: string }>`select person_id as id from family_partners where family_id = ${family}
      union select person_id from family_children where family_id = ${family}`.execute(tx);
    const needed = rows.map(({ id }) => JSON.stringify(['people', id, 'id']));
    if (!patch.some((other) => other.table === 'families' && !other.before && String(other.key.id) === family)) {
      needed.push(JSON.stringify(['families', family, 'id']));
    }
    links.push({ fields: changedFields([row]), needed });
  }
  const entries = patch.flatMap(({ table, key, before }) => holdsEntries(table)
    ? unitsOf(before).map((entry) => ({ path: entryPath(table, key.id, entry), before: undefined, after: true })) : []);
  const asked = [...records.values(), ...links.map(({ needed }) => needed)].flat().map((path) => ({ path, before: undefined, after: true }));
  const prior = await origins(tx, [...changed, ...parents, ...entries, ...asked]);
  const theirs = (path: string) => prior.get(path)?.creator === actor;
  const ownRecord = (table: string, id: unknown) => records.get(JSON.stringify([table, String(id)]))?.every(theirs) ?? false;

  /** A list compared whole: nothing of anyone else's may go or move, and it may only grow on their own record. */
  const ownList = ({ table, key, before, after }: Delta) => {
    const was = unitsOf(before), now = unitsOf(after);
    const gone = without(was, now), came = without(now, was);
    const mine = (entry: Entry) => theirs(entryPath(table, key.id, entry));
    const kept = without(was, gone), order = without(now, came);
    const count = (list: Entry[], tag: string) => list.filter((entry) => tagOf(entry) === tag).length;
    return gone.every(mine) &&
      kept.every((entry, at) => equalValue(entry, order[at]) || mine(entry)) &&
      (came.every((entry) => count(came, tagOf(entry)) <= count(gone, tagOf(entry))) || ownRecord(table, key.id));
  };

  const linked = new Set(links.filter(({ needed }) => needed.every(theirs)).flatMap(({ fields }) => fields.map(({ path }) => path)));
  const newContainers = new Set(changed.filter(({ before }) => before === undefined).map(({ path }) => path));
  const sources = new Set(patch.filter((row) => row.table === 'records' && !row.before).map((row) => String(row.key.id)));
  let touchesEntries = false;
  const own = changed.every(({ path, before }) => {
    if (linked.has(path)) return true;
    const [table, id, column, items, tag] = JSON.parse(path) as string[];
    if (holdsEntries(table) && column === 'units') {
      touchesEntries = true;
      const delta = patch.find((row) => row.table === table && String(row.key.id) === id)!;
      if (items === undefined) return ownList(delta);
      const entry = items === '@items' ? unitsOf(delta.before).find((unit) => tagOf(unit) === tag) : undefined;
      if (entry && theirs(entryPath(table, id, entry))) return true;
      if (before === undefined && ownRecord(table, id)) return true;
    }
    if (table === 'records' && sources.has(id)) return true;   // a new source, judged by what cites it
    if (before !== undefined) return theirs(path);
    const parts = JSON.parse(path) as string[];
    const first = parts.indexOf('@items');
    if (first < 0 || parts.length <= first + 2) return false;
    const parent = JSON.stringify([...parts.slice(0, first + 2), '@exists']);
    return !newContainers.has(parent) && theirs(parent);
  });
  return own && (!sources.size || touchesEntries);
}

/** Records the creator of each entry that appeared. One that replaces another stays theirs only if they changed their own. */
async function trackEntries(tx: Tx, actor: string, id: number, patch: Delta[], restoring: boolean) {
  const found = new Map<string, { path: string; creator: string | null; changed_at: number }>();
  for (const { table, key, before, after } of patch) {
    if (!holdsEntries(table)) continue;
    const was = unitsOf(before), now = unitsOf(after);
    const gone = without(was, now);
    const prior = await origins(tx, gone.map((entry) => ({ path: entryPath(table, key.id, entry), before: undefined, after: true })));
    for (const entry of without(now, was)) {
      const path = entryPath(table, key.id, entry);
      const at = gone.findIndex((old) => tagOf(old) === tagOf(entry));
      const [replaced] = at < 0 ? [] : gone.splice(at, 1);
      const twin = was.some((old) => equalValue(old, entry));   // two identical entries cannot be told apart
      const kept = !replaced || prior.get(entryPath(table, key.id, replaced))?.creator === actor;
      found.set(path, { path, creator: restoring || twin || !kept ? null : actor, changed_at: id });
    }
  }
  const rows = [...found.values()];
  for (let offset = 0; offset < rows.length; offset += 500) {
    await tx.insertInto('contribution_origins').values(rows.slice(offset, offset + 500)).onConflict((oc) => {
      // Undoing brings an entry back as it was, so what is already known about it stands.
      if (restoring) return oc.column('path').doNothing();
      return oc.column('path').doUpdateSet((eb) => ({ creator: eb.ref('excluded.creator'), changed_at: eb.ref('excluded.changed_at') }));
    }).execute();
  }
}

export async function trackContributions(tx: Tx, actor: string, id: number, patch: Delta[], restoring = false) {
  await trackEntries(tx, actor, id, patch, restoring);
  const changed = changedFields(patch);
  const previous = await origins(tx, changed);
  for (const { path, before, after } of changed) {
    if (Array.isArray(before) || Array.isArray(after)) {
      const descendants = path.slice(0, -1) + ',"@items",';
      await tx.updateTable('contribution_origins').set({ creator: null, changed_at: id })
        .where(sql<boolean>`starts_with(path, ${descendants})`).execute();
    }
    const old = previous.get(path);
    // Adding makes a value yours; someone else rewriting it ends that. A removal or a reordering leaves it, for undoing.
    const creator = Array.isArray(after) ? null
      : before === undefined && after !== undefined ? (restoring ? old?.creator ?? null : actor)
      : path.endsWith('"@order"]') || after === undefined || old?.creator === actor ? old?.creator ?? null
      : null;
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
