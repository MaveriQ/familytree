import { personOf } from '@/gedcom/derive';
import type { Node, StoredPerson, StoredTree } from '@/gedcom/node';
import { nameKey, similarNames } from './names';

export interface Candidate { personId: string; score: number; why: string[] }
export interface PersonMatch { incomingId: string; result: 'same' | 'ask' | 'new'; candidates: Candidate[] }

const nodes = (p: StoredPerson) => p.units.map((u) => u.node);
const namesOf = (p: StoredPerson) => nodes(p).filter((n) => n.tag === 'NAME').map((n) => n.value ?? '').filter(Boolean);
const uidsOf = (p: StoredPerson) => nodes(p).filter((n) => n.tag === 'UID' || n.tag === '_UID').map((n) => (n.value ?? '').trim()).filter(Boolean);
const find = (n: Node, tag: string): Node | undefined => n.children.find((c) => c.tag === tag);
export function birthYear(p: StoredPerson): number | undefined {
  const b = nodes(p).find((n) => n.tag === 'BIRT');
  const m = /\b(\d{3,4})\b/.exec((b && find(b, 'DATE')?.value) || '');
  return m ? Number(m[1]) : undefined;
}

interface Relatives { parents: Set<string>; partners: Set<string>; children: Set<string> }
function relativesOf(t: StoredTree): Map<string, Relatives> {
  const m = new Map<string, Relatives>(t.people.map((p) => [p.id, { parents: new Set(), partners: new Set(), children: new Set() }]));
  for (const f of t.families) {
    for (const p of f.partners) {
      const r = m.get(p.personId);
      if (!r) continue;
      f.partners.forEach((o) => o.personId !== p.personId && r.partners.add(o.personId));
      f.children.forEach((c) => r.children.add(c.personId));
    }
    for (const c of f.children) {
      const r = m.get(c.personId);
      if (r) f.partners.forEach((p) => r.parents.add(p.personId));
    }
  }
  return m;
}

const compatibleSex = (a: StoredPerson, b: StoredPerson) => {
  const x = personOf(a).sex, y = personOf(b).sex;
  return x === y || x === 'unknown' || y === 'unknown';
};
const compatibleYears = (a: StoredPerson, b: StoredPerson) => {
  const x = birthYear(a), y = birthYear(b);
  return x === undefined || y === undefined || Math.abs(x - y) <= 2;
};

export function matchPeople(existing: StoredTree, incoming: StoredTree): PersonMatch[] {
  if (existing.people.length === 0) return incoming.people.map((p) => ({ incomingId: p.id, result: 'new', candidates: [] }));
  const exRel = relativesOf(existing), inRel = relativesOf(incoming);
  const claimed = new Set<string>();
  const same = new Map<string, string>();     // incoming id -> existing id

  // Certain: the same UID, or the same name, with nothing against it, and only one such person.
  for (const p of incoming.people) {
    const uids = new Set(uidsOf(p)), keys = new Set(namesOf(p).map(nameKey));
    const byUid = existing.people.filter((e) => uidsOf(e).some((u) => uids.has(u)));
    const pool = byUid.length > 0 ? byUid
      : existing.people.filter((e) => compatibleSex(p, e) && compatibleYears(p, e) && namesOf(e).some((n) => keys.has(nameKey(n))));
    if (pool.length === 1 && !claimed.has(pool[0].id)) { same.set(p.id, pool[0].id); claimed.add(pool[0].id); }
  }

  const out: PersonMatch[] = [];
  for (const p of incoming.people) {
    if (same.has(p.id)) { out.push({ incomingId: p.id, result: 'same', candidates: [{ personId: same.get(p.id)!, score: 1, why: [] }] }); continue; }
    const keys = new Set(namesOf(p).map(nameKey));
    const pool = existing.people.filter((e) => !claimed.has(e.id) || namesOf(e).some((n) => keys.has(nameKey(n))))
      .filter((e) => compatibleSex(p, e) && compatibleYears(p, e))
      .filter((e) => namesOf(e).some((n) => keys.has(nameKey(n)) || namesOf(p).some((m) => similarNames(n, m))));
    const mine = inRel.get(p.id)!;
    const scored: Candidate[] = pool.map((e) => {
      const theirs = exRel.get(e.id)!;
      const why: string[] = [];
      let score = 1;
      const hit = (ids: Set<string>, against: Set<string>, label: string) => {
        const n = [...ids].filter((i) => same.has(i) && against.has(same.get(i)!)).length;
        if (n > 0) { score += 2 * n; why.push(label); }
      };
      hit(mine.parents, theirs.parents, 'same parents');
      hit(mine.partners, theirs.partners, 'same partner');
      hit(mine.children, theirs.children, 'same children');
      const by = birthYear(p), ey = birthYear(e);
      if (by !== undefined && by === ey) { score += 1; why.push(`born ${by} in both`); }
      return { personId: e.id, score, why };
    }).sort((a, b) => b.score - a.score);
    out.push({ incomingId: p.id, result: scored.length ? 'ask' : 'new', candidates: scored.slice(0, 3) });
  }
  return out;
}

/** incoming family id -> the existing family it is, or null for a new one. `people` maps incoming person ids to existing ones. */
export function matchFamilies(existing: StoredTree, incoming: StoredTree, people: Map<string, string>): Map<string, string | null> {
  const out = new Map<string, string | null>();
  for (const f of incoming.families) {
    const ps = new Set(f.partners.map((p) => people.get(p.personId)));
    const kids = new Set(f.children.map((c) => people.get(c.personId)).filter((x): x is string => !!x));
    let hit: string | null = null;
    for (const e of existing.families) {
      if (hit) break;
      const es = new Set(e.partners.map((p) => p.personId));
      if (ps.size !== es.size || [...ps].some((x) => !x || !es.has(x))) continue;
      if (ps.size >= 2 || e.children.some((c) => kids.has(c.personId))) hit = e.id;
    }
    out.set(f.id, hit);
  }
  return out;
}
