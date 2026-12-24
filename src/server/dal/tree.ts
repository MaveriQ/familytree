import { createHash } from 'node:crypto';
import type { Kysely } from 'kysely';
import type { Database } from '@/db/schema';
import type { Check } from '@/domain/checks';
import type { TreeData } from '@/domain/types';
import { storedToTree } from '@/gedcom/derive';
import { emptyStored, type ChildLink, type Dialect, type Node, type PartnerLink, type StoredFamily, type StoredPerson, type StoredRecord, type StoredTree, type Unit } from '@/gedcom/node';
import { ALL_ACTIONS, accessFor, type Action, type Member } from '../access';
import { Forbidden } from '../errors';
import { checksFor, treeFor } from '../redact';
import { latestActionId, readSnapshot, type Tx } from './action';

export { Forbidden };

/** For actions that don't depend on a particular person: the same check, with nobody in particular in mind. */
export function assertCan(member: Member, action: Action): void {
  if (!accessFor(member, { people: new Map(), families: new Map() }).can(action)) throw new Forbidden();
}

type Q = Kysely<Database> | Tx;
const json = (v: unknown) => JSON.stringify(v);
const same = (a: unknown, b: unknown) => json(a) === json(b);
const CHUNK = 500;
async function inChunks<T>(rows: T[], run: (part: T[]) => Promise<unknown>) {
  for (let i = 0; i < rows.length; i += CHUNK) await run(rows.slice(i, i + CHUNK));
}

/** Internal: callers must already have passed `accessFor`. */
export async function loadStored(d: Q): Promise<StoredTree> {
  const info = await d.selectFrom('tree_info').selectAll().where('id', '=', 1).executeTakeFirstOrThrow();
  const [people, families, partners, children, records] = await Promise.all([
    d.selectFrom('people').selectAll().where('deleted_at', 'is', null).orderBy('seq').execute(),
    d.selectFrom('families').selectAll().where('deleted_at', 'is', null).orderBy('seq').execute(),
    d.selectFrom('family_partners').selectAll().orderBy('family_id').orderBy('position').execute(),
    d.selectFrom('family_children').selectAll().orderBy('family_id').orderBy('position').execute(),
    d.selectFrom('records').selectAll().where('deleted_at', 'is', null).orderBy('seq').execute(),
  ]);
  const byFamily = new Map<string, StoredFamily>();
  const out: StoredFamily[] = families.map((f) => {
    const s: StoredFamily = { id: f.id, units: f.units as Unit[], partners: [], children: [] };
    byFamily.set(f.id, s);
    return s;
  });
  for (const p of partners) {
    byFamily.get(p.family_id)?.partners.push({ personId: p.person_id, tag: p.tag as 'HUSB' | 'WIFE', onFamily: p.on_family as Node[], onPerson: p.on_person as Node[], dialect: p.dialect as Dialect });
  }
  for (const c of children) {
    const link: ChildLink = { personId: c.person_id, link: c.link as ChildLink['link'], onFamily: c.on_family as Node[], onPerson: c.on_person as Node[], dialect: c.dialect as Dialect };
    if (c.pedi) link.pedi = c.pedi as Node;
    byFamily.get(c.family_id)?.children.push(link);
  }
  return {
    header: info.header as Unit[], schema: info.schema as { tag: string; uri: string }[],
    people: people.map((p): StoredPerson => ({ id: p.id, placeholder: p.placeholder, units: p.units as Unit[] })),
    families: out,
    records: records.map((r): StoredRecord => ({ id: r.id, tag: r.tag, ...(r.value !== null ? { value: r.value } : {}), units: r.units as Unit[], dialect: r.dialect as Dialect })),
  };
}

const linkKey = (f: string, p: string) => `${f}\u0000${p}`;
const partnerRow = (family_id: string, l: PartnerLink, position: number) =>
  ({ family_id, person_id: l.personId, position, tag: l.tag, on_family: json(l.onFamily), on_person: json(l.onPerson), dialect: l.dialect });
const childRow = (family_id: string, l: ChildLink, position: number) =>
  ({ family_id, person_id: l.personId, position, link: l.link, pedi: l.pedi ? json(l.pedi) : null, on_family: json(l.onFamily), on_person: json(l.onPerson), dialect: l.dialect });

/** Writes only what differs between `before` and `after`, so history shows only real changes. */
export async function saveStored(tx: Tx, before: StoredTree, after: StoredTree): Promise<void> {
  const prevP = new Map(before.people.map((p) => [p.id, p]));
  const nextP = new Map(after.people.map((p) => [p.id, p]));
  const prevF = new Map(before.families.map((f) => [f.id, f]));
  const nextF = new Map(after.families.map((f) => [f.id, f]));
  const prevR = new Map(before.records.map((r) => [r.id, r]));
  const nextR = new Map(after.records.map((r) => [r.id, r]));

  const flatten = <L extends { personId: string }>(fs: StoredFamily[], pick: (f: StoredFamily) => L[]) => {
    const m = new Map<string, { familyId: string; position: number; link: L }>();
    for (const f of fs) pick(f).forEach((link, position) => m.set(linkKey(f.id, link.personId), { familyId: f.id, position, link }));
    return m;
  };
  const prevPL = flatten(before.families, (f) => f.partners), nextPL = flatten(after.families, (f) => f.partners);
  const prevCL = flatten(before.families, (f) => f.children), nextCL = flatten(after.families, (f) => f.children);

  // 1. links that go away (before the people and families they point to)
  for (const [k, v] of prevPL) if (!nextPL.has(k)) await tx.deleteFrom('family_partners').where('family_id', '=', v.familyId).where('person_id', '=', v.link.personId).execute();
  for (const [k, v] of prevCL) if (!nextCL.has(k)) await tx.deleteFrom('family_children').where('family_id', '=', v.familyId).where('person_id', '=', v.link.personId).execute();
  for (const id of prevF.keys()) if (!nextF.has(id)) await tx.deleteFrom('families').where('id', '=', id).execute();
  for (const id of prevP.keys()) if (!nextP.has(id)) await tx.deleteFrom('people').where('id', '=', id).execute();
  for (const id of prevR.keys()) if (!nextR.has(id)) await tx.deleteFrom('records').where('id', '=', id).execute();

  // 2. people, families and records: new ones in file order, then changed ones
  await inChunks(after.people.filter((p) => !prevP.has(p.id)).map((p) => ({ id: p.id, placeholder: p.placeholder, units: json(p.units) })), (v) => tx.insertInto('people').values(v).execute());
  await inChunks(after.families.filter((f) => !prevF.has(f.id)).map((f) => ({ id: f.id, units: json(f.units) })), (v) => tx.insertInto('families').values(v).execute());
  await inChunks(after.records.filter((r) => !prevR.has(r.id)).map((r) => ({ id: r.id, tag: r.tag, value: r.value ?? null, units: json(r.units), dialect: r.dialect })), (v) => tx.insertInto('records').values(v).execute());
  for (const p of after.people) {
    const old = prevP.get(p.id);
    if (old && (old.placeholder !== p.placeholder || !same(old.units, p.units))) await tx.updateTable('people').set({ placeholder: p.placeholder, units: json(p.units) }).where('id', '=', p.id).execute();
  }
  for (const f of after.families) {
    const old = prevF.get(f.id);
    if (old && !same(old.units, f.units)) await tx.updateTable('families').set({ units: json(f.units) }).where('id', '=', f.id).execute();
  }
  for (const r of after.records) {
    const old = prevR.get(r.id);
    if (old && (old.tag !== r.tag || old.value !== r.value || old.dialect !== r.dialect || !same(old.units, r.units))) {
      await tx.updateTable('records').set({ tag: r.tag, value: r.value ?? null, units: json(r.units), dialect: r.dialect }).where('id', '=', r.id).execute();
    }
  }

  // 3. links that are new or changed
  await inChunks([...nextPL].filter(([k]) => !prevPL.has(k)).map(([, v]) => partnerRow(v.familyId, v.link, v.position)), (v) => tx.insertInto('family_partners').values(v).execute());
  await inChunks([...nextCL].filter(([k]) => !prevCL.has(k)).map(([, v]) => childRow(v.familyId, v.link, v.position)), (v) => tx.insertInto('family_children').values(v).execute());
  for (const [k, v] of nextPL) {
    const old = prevPL.get(k);
    if (old && (old.position !== v.position || !same(old.link, v.link))) {
      const { family_id, person_id, ...set } = partnerRow(v.familyId, v.link, v.position);
      await tx.updateTable('family_partners').set(set).where('family_id', '=', family_id).where('person_id', '=', person_id).execute();
    }
  }
  for (const [k, v] of nextCL) {
    const old = prevCL.get(k);
    if (old && (old.position !== v.position || !same(old.link, v.link))) {
      const { family_id, person_id, ...set } = childRow(v.familyId, v.link, v.position);
      await tx.updateTable('family_children').set(set).where('family_id', '=', family_id).where('person_id', '=', person_id).execute();
    }
  }

  if (!same(before.header, after.header) || !same(before.schema, after.schema)) {
    await tx.updateTable('tree_info').set({ header: json(after.header), schema: json(after.schema) }).where('id', '=', 1).execute();
  }
}

export interface TreeView { data: TreeData; start: string; checks: Check[]; storeKey: string; version: number; can: Action[]; homePerson: string | null; homeNeverSet: boolean; showTour: boolean }

/** What this member may see of the tree, or null when there is no tree yet. */
export async function readTreeFor(d: Kysely<Database>, member: Member): Promise<TreeView | null> {
  const { stored, info, version, mine } = await readSnapshot(d, async (tx) => ({
    stored: await loadStored(tx),
    info: await tx.selectFrom('tree_info').select(['store_key', 'start_person']).where('id', '=', 1).executeTakeFirstOrThrow(),
    version: await latestActionId(tx),
    mine: await tx.selectFrom('members').select(['home_person', 'tour_seen_at']).where('id', '=', member.id).executeTakeFirstOrThrow(),
  }));
  const home = mine.home_person ?? null;
  const tree = storedToTree(stored);
  const a = accessFor(member, tree);
  if (!a.can('read')) throw new Forbidden();
  if (stored.people.length === 0) return null;
  const data = treeFor(a, tree);
  const ids = new Set(data.people.map((p) => p.id));
  const want = [info.start_person, process.env.FAMILY_START].find((x): x is string => !!x && ids.has(x));
  return {
    data, start: want ?? data.people[0].id,
    homePerson: home && ids.has(home) ? home : null, homeNeverSet: home === null, checks: checksFor(a, tree),
    // The browser's "This is me" is kept per member; the key reveals no member id.
    storeKey: createHash('sha256').update(`${info.store_key}:${member.id}`).digest('hex').slice(0, 24),
    version, can: ALL_ACTIONS.filter((x) => a.can(x)),
    showTour: member.role === 'editor' && !mine.tour_seen_at,
  };
}

export { emptyStored };
