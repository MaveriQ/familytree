import { treeChecks, type Check } from '@/domain/checks';
import { fromData, toData } from '@/domain/tree';
import type { Family, Tree, TreeData } from '@/domain/types';
import { personOf } from '@/gedcom/derive';
import type { ChildLink, Node, PartnerLink, StoredFamily, StoredPerson, StoredRecord, StoredTree, Unit } from '@/gedcom/node';
import type { Access, Visibility } from './access';

/** What a view-only member may see of a deceased person. Not the editor's catalogue of facts. */
export const VIEWER_FACT_TAGS = ['BIRT', 'CHR', 'BAPM', 'DEAT', 'BURI', 'CREM', 'ADOP', 'OCCU', 'EDUC', 'RESI', 'RELI', 'NATI', 'TITL',
  'IMMI', 'EMIG', 'GRAD', 'ENGA', 'EVEN', 'FACT', 'CENS', 'PROB', 'WILL', 'NATU', 'RETI'];
/** …and of a couple, when both are deceased. */
export const VIEWER_FAMILY_TAGS = ['MARR', 'DIV', 'ANUL', 'ENGA'];
const NAME_PARTS = ['GIVN', 'SURN', 'NPFX', 'NSFX', 'SPFX', 'NICK', 'TYPE', 'LANG'];
const FACT_PARTS = ['DATE', 'AGE', 'TYPE', 'CAUS'];
const RANK: Record<Visibility, number> = { full: 3, public: 2, basic: 1, none: 0 };

// ---- cutting units down for a `public` person or couple
function cutName(n: Node): Node {
  const kids = n.children.filter((c) => NAME_PARTS.includes(c.tag)).map((c) => ({ ...c, children: [] as Node[] }));
  const tran = n.children.filter((c) => c.tag === 'TRAN').map(cutName);
  return { tag: n.tag, value: n.value, children: [...kids, ...tran] };
}
function cutFact(n: Node): Node {
  const kids: Node[] = [];
  for (const c of n.children) {
    if (c.tag === 'DATE') kids.push({ tag: 'DATE', value: c.value, children: c.children.filter((x) => x.tag === 'TIME' || x.tag === 'PHRASE').map((x) => ({ tag: x.tag, value: x.value, children: [] })) });
    else if (c.tag === 'PLAC') kids.push({ tag: 'PLAC', value: c.value, children: c.children.filter((x) => x.tag === 'FORM' || x.tag === 'MAP').map((x) => ({ tag: x.tag, value: x.value, children: x.children.filter((y) => y.tag === 'LATI' || y.tag === 'LONG').map((y) => ({ ...y, children: [] })) })) });
    else if (FACT_PARTS.includes(c.tag)) kids.push({ tag: c.tag, value: c.value, children: [] });
  }
  return { tag: n.tag, value: n.value, children: kids };
}
function publicPerson(units: Unit[]): Unit[] {
  const out: Unit[] = [];
  for (const u of units) {
    if (u.node.tag === 'NAME') out.push({ ...u, node: cutName(u.node) });
    else if (u.node.tag === 'SEX') out.push({ ...u, node: { tag: 'SEX', value: u.node.value, children: [] } });
    else if (VIEWER_FACT_TAGS.includes(u.node.tag)) out.push({ ...u, node: cutFact(u.node) });
  }
  return out;
}
function basicPerson(units: Unit[]): Unit[] {
  const name = units.find((u) => u.node.tag === 'NAME');
  const sex = units.find((u) => u.node.tag === 'SEX');
  return [...(name ? [{ ...name, node: { tag: 'NAME', value: name.node.value, children: [] } }] : []), ...(sex ? [{ ...sex, node: { tag: 'SEX', value: sex.node.value, children: [] } }] : [])];
}
function publicFamily(units: Unit[]): Unit[] {
  return units.filter((u) => VIEWER_FAMILY_TAGS.includes(u.node.tag)).map((u) => ({ ...u, node: cutFact(u.node) }));
}

export function storedFor(a: Access, s: StoredTree, living: 'include' | 'leave-out'): StoredTree {
  const tree = { people: new Map(s.people.map((p) => [p.id, personOf(p)])) };
  const level = (id: string): Visibility => {
    const v = a.see(id);
    if (v === 'full' && living === 'leave-out' && tree.people.get(id)?.living !== 'deceased') return 'basic';
    return v;
  };
  // Nothing to hide only when everything was asked for and the member is no viewer (a tree with no people still has records).
  if (living === 'include' && a.member.role !== 'viewer' && s.people.every((p) => level(p.id) === 'full')) return s;

  const viewerMode = a.member.role === 'viewer';
  const personIds = new Set(s.people.map((p) => p.id));
  const famLevel = new Map<string, Visibility>();
  for (const f of s.families) {
    const ls = f.partners.map((p) => level(p.personId));
    famLevel.set(f.id, ls.length === 0 ? 'basic' : ls.reduce((m, l) => (RANK[l] < RANK[m] ? l : m), 'full' as Visibility));
  }
  const familyIds = new Set(s.families.map((f) => f.id));

  /** Drops pointers to anyone or any family that isn't fully visible. Pointers to records stay (they are checked for reach later). */
  const clean = (n: Node): Node | null => {
    if (n.ref !== undefined) {
      if (personIds.has(n.ref) && level(n.ref) !== 'full') return null;
      if (familyIds.has(n.ref) && famLevel.get(n.ref) !== 'full') return null;
    }
    return { ...n, children: n.children.map(clean).filter((c): c is Node => c !== null) };
  };
  const cleanUnits = (us: Unit[]): Unit[] => us.map((u) => ({ ...u, node: clean(u.node) })).filter((u): u is Unit => u.node !== null);
  const cleanNodes = (ns: Node[]): Node[] => ns.map(clean).filter((c): c is Node => c !== null);

  const people: StoredPerson[] = [];
  for (const p of s.people) {
    const l = level(p.id);
    if (l === 'none') continue;
    people.push({ ...p, units: l === 'full' ? cleanUnits(p.units) : l === 'public' ? publicPerson(p.units) : basicPerson(p.units) });
  }
  const kept = new Set(people.map((p) => p.id));

  const families: StoredFamily[] = [];
  for (const f of s.families) {
    const fl = famLevel.get(f.id)!;
    const partners: PartnerLink[] = f.partners.filter((l) => kept.has(l.personId)).map((l) => {
      const v = level(l.personId);
      return v === 'full' ? { ...l, onFamily: cleanNodes(l.onFamily), onPerson: cleanNodes(l.onPerson) } : { ...l, onFamily: [], onPerson: [] };
    });
    const children: ChildLink[] = f.children.filter((c) => kept.has(c.personId)).map((c) => {
      const v = level(c.personId);
      if (v === 'full') return { ...c, onFamily: cleanNodes(c.onFamily), onPerson: cleanNodes(c.onPerson), pedi: c.pedi && clean(c.pedi) ? clean(c.pedi)! : undefined };
      if (v === 'public') return { ...c, pedi: undefined, onFamily: [], onPerson: [] };
      return { ...c, link: 'not-stated', pedi: undefined, onFamily: [], onPerson: [] };
    });
    if (partners.length === 0 && children.length === 0) continue;
    const units = fl === 'full' ? cleanUnits(f.units) : fl === 'public' && f.partners.length === 2 ? publicFamily(f.units) : [];
    families.push({ id: f.id, units, partners, children });
  }

  if (viewerMode) return { header: [], schema: [], people, families, records: [] };

  // Owners and editors: keep the header, and only the records something kept points to.
  const header = cleanUnits(s.header);
  const byId = new Map(s.records.map((r) => [r.id, r]));
  const reached = new Set<string>();
  const queue: string[] = [];
  const reach = (n: Node) => {
    if (n.ref !== undefined && byId.has(n.ref) && !reached.has(n.ref)) { reached.add(n.ref); queue.push(n.ref); }
    n.children.forEach(reach);
  };
  const from = (ns: Node[]) => ns.forEach(reach);
  from(header.map((u) => u.node));
  for (const p of people) from(p.units.map((u) => u.node));
  for (const f of families) {
    from(f.units.map((u) => u.node));
    for (const l of f.partners) { from(l.onFamily); from(l.onPerson); }
    for (const c of f.children) { from(c.onFamily); from(c.onPerson); if (c.pedi) reach(c.pedi); }
  }
  const records: StoredRecord[] = [];
  const done = new Map<string, StoredRecord>();
  while (queue.length) {
    const r = byId.get(queue.shift()!)!;
    const units = cleanUnits(r.units);
    done.set(r.id, { ...r, units });
    from(units.map((u) => u.node));
  }
  for (const r of s.records) if (done.has(r.id)) records.push(done.get(r.id)!);

  const used = new Set<string>();
  const collect = (n: Node) => { used.add(n.tag); n.children.forEach(collect); };
  [...header, ...people.flatMap((p) => p.units), ...families.flatMap((f) => f.units), ...records.flatMap((r) => r.units)].forEach((u) => collect(u.node));
  records.forEach((r) => used.add(r.tag));
  return { header, schema: s.schema.filter((t) => used.has(t.tag)), people, families, records };
}

// ---- the same rules, on the tree the screen draws
export function treeFor(a: Access, tree: Tree): TreeData {
  const level = (id: string) => a.see(id);
  const people = [...tree.people.values()].filter((p) => level(p.id) !== 'none').map((p) =>
    level(p.id) === 'basic' ? { ...p, living: 'living' as const, otherNames: [] } : p);
  const kept = new Set(people.map((p) => p.id));
  const families: Family[] = [];
  for (const f of tree.families.values()) {
    const partners = f.partners.filter((id) => kept.has(id));
    const children = f.children.filter((c) => kept.has(c.personId)).map((c) => (level(c.personId) === 'basic' ? { ...c, link: 'not-stated' as const } : c));
    if (partners.length === 0 && children.length === 0) continue;
    const open = f.partners.length === 2 && f.partners.every((id) => level(id) === 'full' || level(id) === 'public');
    families.push({ id: f.id, partners, children, coupleStatus: open ? f.coupleStatus : 'not-stated' });
  }
  return toData({ people: new Map(people.map((p) => [p.id, p])), families: new Map(families.map((f) => [f.id, f])) });
}

export function checksFor(a: Access, tree: Tree): Check[] {
  return treeChecks(fromData(treeFor(a, tree)));
}
