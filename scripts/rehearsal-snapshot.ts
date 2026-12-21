import { readFileSync } from 'node:fs';
import { Client } from 'pg';

/** One row, as the database holds it, written out as plain JSON. */
type Row = Record<string, unknown>;
export interface Snapshot {
  actions: Row[]; changes: Row[]; imports: Row[]; members: Row[];
  digests: Record<string, string>;      // one md5 of each tree table's full content, in a fixed order
  counts: Record<string, number>;       // for the printed summary only
}

const TREE_TABLES: Record<string, string> = {
  people: 'id', families: 'id', family_partners: 'family_id, person_id', family_children: 'family_id, person_id', records: 'id', tree_info: 'id',
};

/** Reads everything the rehearsal compares. Read-only. */
export async function takeSnapshot(url: string): Promise<Snapshot> {
  const c = new Client({ connectionString: url });
  await c.connect();
  try {
    await c.query('begin read only');
    const rows = async (sql: string): Promise<Row[]> => (await c.query(`select coalesce(jsonb_agg(j), '[]') as r from (${sql}) q`)).rows[0].r;
    const digests: Record<string, string> = {}, counts: Record<string, number> = {};
    for (const [t, order] of Object.entries(TREE_TABLES)) {
      const r = (await c.query(`select md5(coalesce(string_agg(to_jsonb(t)::text, '|' order by ${order}), '')) as h, count(*)::int as n from ${t} t`)).rows[0];
      digests[t] = r.h; counts[t] = r.n;
    }
    const snap: Snapshot = {
      actions: await rows(`select to_jsonb(a) - array(
        select field from (values ('undo_of'), ('information_source')) as optional(field)
        where to_jsonb(a)->>field is null
      ) as j from actions a order by id`),
      changes: await rows(`select to_jsonb(ch) as j from changes ch order by id`),
      imports: await rows(`select jsonb_build_object('id', id, 'member_id', member_id, 'sha256', sha256, 'status', status) as j from imports order by id`),
      members: await rows(`select to_jsonb(m) as j from members m order by id`),
      digests, counts,
    };
    await c.query('rollback');
    snap.counts.actions = snap.actions.length; snap.counts.changes = snap.changes.length;
    snap.counts.imports = snap.imports.length; snap.counts.members = snap.members.length;
    return snap;
  } finally { await c.end(); }
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const byId = (rows: Row[]) => new Map(rows.map((r) => [String(r.id), r]));
/** Every row of `before` is in `after`, unchanged. */
const kept = (before: Row[], after: Row[]) => { const a = byId(after); return before.every((r) => same(r, a.get(String(r.id)))); };
const fresh = (before: Row[], after: Row[]) => { const b = byId(before); return after.filter((r) => !b.has(String(r.id))); };

/** The upgrade (migrating the copy) must not change a single row of history, tree or imports, and must retire the two stand-ins. */
export function compareUpgrade(before: Snapshot, after: Snapshot): string[] {
  const failed: string[] = [];
  if (!same(before.actions, after.actions)) failed.push('actions-identical');
  if (!same(before.changes, after.changes)) failed.push('changes-identical');
  if (!same(before.digests, after.digests)) failed.push('tree-digests-identical');
  if (!same(before.imports, after.imports)) failed.push('imports-identical');
  const m = byId(after.members);
  const ok = m.get('local-editor')?.status === 'removed' && m.get('local-viewer')?.status === 'removed'
    && m.get('local-owner')?.status === 'active' && m.get('local-owner')?.clerk_user_id === null;
  if (!ok) failed.push('stand-ins-removed');
  return failed;
}

/** The first owner claim adds exactly one action and one change, and leaves everything else as it was. */
export function compareClaim(before: Snapshot, after: Snapshot): string[] {
  const failed: string[] = [];
  if (!kept(before.actions, after.actions) || !kept(before.changes, after.changes)) failed.push('history-preserved');
  const newActions = fresh(before.actions, after.actions);
  const a = newActions[0];
  if (newActions.length !== 1 || a.kind !== 'access' || a.member_id !== 'local-owner' || a.summary !== 'The first owner was set up: Test Owner (owner@example.com)') failed.push('one-new-action');
  const newChanges = fresh(before.changes, after.changes);
  const c = newChanges[0] as { action_id?: unknown; table_name?: unknown; row_key?: { id?: unknown }; before?: Row; after?: Row } | undefined;
  if (newChanges.length !== 1 || !a || !c || c.action_id !== a.id || c.table_name !== 'members' || c.row_key?.id !== 'local-owner'
    || c.before?.status !== 'active' || c.after?.status !== 'invited' || c.after?.name !== 'Test Owner' || c.after?.email !== 'owner@example.com') failed.push('one-new-change');
  if (!same(before.digests, after.digests)) failed.push('tree-digests-identical');
  if (!same(before.imports, after.imports)) failed.push('imports-identical');
  const was = byId(before.members), now = byId(after.members);
  if (after.members.length !== 3 || !['local-editor', 'local-viewer'].every((id) => same(was.get(id), now.get(id)))) failed.push('members-three');
  return failed;
}

/** The source database must be exactly as it was: the rehearsal only ever reads it. */
export function compareSource(before: Snapshot, after: Snapshot): string[] {
  const failed: string[] = [];
  if (!same(before.actions, after.actions)) failed.push('actions-identical');
  if (!same(before.changes, after.changes)) failed.push('changes-identical');
  if (!same(before.digests, after.digests)) failed.push('tree-digests-identical');
  if (!same(before.imports, after.imports)) failed.push('imports-identical');
  if (!same(before.members, after.members)) failed.push('members-identical');
  return failed;
}

/**
 * True only if this exact address leads to the database holding this run's marker. The rehearsal checks it through the same
 * address it then migrates, so it can never verify one database and write to another.
 */
export async function verifyMarker(url: string, run: string): Promise<boolean> {
  const c = new Client({ connectionString: url });
  try {
    await c.connect();
    const r = await c.query('select run from rehearsal_marker');
    return r.rowCount === 1 && r.rows[0].run === run;
  } catch { return false; }
  finally { await c.end().catch(() => undefined); }
}

const read = (f: string): Snapshot => JSON.parse(readFileSync(f, 'utf8'));
const COMPARE = { 'compare-upgrade': compareUpgrade, 'compare-claim': compareClaim, 'compare-source': compareSource } as const;

async function main(args: string[]): Promise<number> {
  const [cmd, a, b] = args;
  if (cmd === 'marker' && a && b) { const ok = await verifyMarker(a, b); if (!ok) console.error('This address does not lead to the database that was created for this run.'); return ok ? 0 : 1; }
  if (cmd === 'snapshot' && a) { console.log(JSON.stringify(await takeSnapshot(a))); return 0; }
  if (cmd in COMPARE && a && b) {
    const failed = COMPARE[cmd as keyof typeof COMPARE](read(a), read(b));
    if (failed.length) { console.error(`${cmd} FAILED: ${failed.join(', ')}`); return 1; }
    console.log(`${cmd}: ok`);
    return 0;
  }
  console.error('Usage: rehearsal-snapshot.ts marker <url> <run> | snapshot <url> | compare-upgrade|compare-claim|compare-source <before.json> <after.json>');
  return 2;
}
if (process.argv[1]?.endsWith('rehearsal-snapshot.ts')) main(process.argv.slice(2)).then((code) => process.exit(code), (e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
