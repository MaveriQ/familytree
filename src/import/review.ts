import { cleanName, coupleStatusOf, personOf } from '@/gedcom/derive';
import { labelOf } from '@/gedcom/labels';
import type { ChildLink, Dialect, Node, PartnerLink, Problem, StoredFamily, StoredPerson, StoredRecord, StoredTree, Unit } from '@/gedcom/node';
import { matchFamilies, matchPeople, type Candidate, type PersonMatch } from './match';
import { nameKey } from './names';

export type Choice = 'add' | 'skip' | 'replace' | 'both';
export interface Question {
  incomingId: string; name: string; context: string;
  candidates: (Candidate & { name: string; context: string })[];
  likely: string | null;            // the likeliest candidate, only pointed at: nothing is ever answered for a person
  answer: string | null;            // what has been chosen so far: an existing id, or 'new'
}
export interface AutoMatch { incomingId: string; name: string; existingId: string; existingName: string; context: string; choice: string }
export interface Detail {
  key: string;                      // stable: `${ownerKind}:${ownerId}:${n}`
  ownerKind: 'person' | 'family' | 'link'; ownerId: string; ownerName: string;
  kind: 'new' | 'more' | 'conflict' | 'death';
  label: string; existing?: string; incoming: string;
  target: string;                   // the existing person or family this row is about: an answer given for another one doesn't carry over
  choices: Choice[]; suggested: Choice | null;   // null: a person must choose (death records)
}
export interface Review {
  questions: Question[]; autoMatches: AutoMatch[]; details: Detail[];
  newPeople: { incomingId: string; name: string; context: string }[];
  newFamilies: number; unattachedRecords: number;
  unmarried: { incomingId: string; key: string; label: string }[];
  problems: Problem[]; ignoredChangeDates: number;
  nothingNew: boolean;
}
export interface Decisions { matches: Record<string, string | 'new'>; details: Record<string, Choice>; markMarried: string[] }
type IdAllocator = (kind: 'INDI' | 'FAM' | 'other', xref: string) => string;

const SINGLE = new Set(['BIRT', 'CHR', 'BAPM', 'DEAT', 'BURI', 'CREM', 'SEX', 'MARR', 'DIV', 'ANUL', 'ENGA']);
const isEmpty = (t: StoredTree) => t.people.length === 0 && t.families.length === 0 && t.records.length === 0;
const child = (n: Node, tag: string) => n.children.find((c) => c.tag === tag);

function summary(n: Node): string {
  if (n.tag === 'NAME') return cleanName(n.value ?? '');
  const bits = [child(n, 'DATE')?.value, child(n, 'PLAC')?.value].filter((x): x is string => !!x);
  if (bits.length) return bits.join(', ');
  return n.value === 'Y' ? 'Yes' : (n.value ?? '');
}
const NAME_PARTS_ONCE = new Set(['GIVN', 'SURN', 'SPFX', 'NPFX', 'NSFX']);
const PART_WORDS: Record<string, string> = { GIVN: 'given name', SURN: 'surname', SPFX: 'surname prefix', NPFX: 'title', NSFX: 'suffix', NICK: 'nickname' };
const makesDeceased = (n: Node) =>
  (n.tag === 'DEAT' && (n.value?.trim().toUpperCase() === 'Y' || n.children.some((c) => c.tag === 'DATE' || c.tag === 'PLAC'))) || n.tag === 'BURI' || n.tag === 'CREM';

type Act =
  | { t: 'unit'; owner: 'person' | 'family'; existingId: string; unit: Unit; replaceIndex?: number; merge?: true; parts?: true }
  | { t: 'link-new'; familyId: string; kind: 'partner' | 'child'; link: PartnerLink | ChildLink }
  | { t: 'link-set'; familyId: string; personId: string; link: ChildLink; mode: 'merge' | 'replace' };

interface Analysis {
  pm: PersonMatch[]; personMap: Map<string, string | null>; unanswered: string[]; duplicates: string[];
  famMap: Map<string, string | null>; details: Detail[]; acts: Map<string, Act>;
  ignored: number; unmarried: { incomingId: string; key: string; label: string }[]; unattached: StoredRecord[];
  recMatch: (id: string) => string | null; refKey: (ref: string) => string;
}

export const nameOf = (t: StoredTree, id: string) => { const p = t.people.find((x) => x.id === id); return p ? personOf(p).name : id; };
export function contextOf(t: StoredTree, id: string): string {
  const parents = t.families.find((f) => f.children.some((c) => c.personId === id));
  if (parents && parents.partners.length) return `child of ${parents.partners.map((p) => nameOf(t, p.personId)).join(' and ')}`;
  const partners = t.families.filter((f) => f.partners.some((p) => p.personId === id)).flatMap((f) => f.partners.filter((p) => p.personId !== id));
  return partners.length ? `partner of ${[...new Set(partners.map((p) => nameOf(t, p.personId)))].join(' and ')}` : '';
}

function analyze(existing: StoredTree, incoming: StoredTree, matches: Record<string, string>): Analysis {
  const exP = new Map(existing.people.map((p) => [p.id, p]));
  const exF = new Map(existing.families.map((f) => [f.id, f]));
  const inP = new Map(incoming.people.map((p) => [p.id, p]));
  const inF = new Map(incoming.families.map((f) => [f.id, f]));
  const inR = new Map(incoming.records.map((r) => [r.id, r]));

  const pm = matchPeople(existing, incoming);
  const personMap = new Map<string, string | null>();
  const unanswered: string[] = [];
  for (const m of pm) {
    const a = matches[m.incomingId];
    if (a === 'new') personMap.set(m.incomingId, null);
    else if (a !== undefined && exP.has(a)) personMap.set(m.incomingId, a);
    else if (m.result === 'same') personMap.set(m.incomingId, m.candidates[0].personId);
    else if (m.result === 'new') personMap.set(m.incomingId, null);
    else unanswered.push(m.incomingId);
  }
  const taken = new Map<string, number>();
  for (const v of personMap.values()) if (v) taken.set(v, (taken.get(v) ?? 0) + 1);
  const duplicates = [...taken].filter(([, n]) => n > 1).map(([id]) => `Two people in this file are matched to ${nameOf(existing, id)}. Change one of them.`);
  const famMap = matchFamilies(existing, incoming, new Map([...personMap].filter((e): e is [string, string] => !!e[1])));

  // Records: equal content means the same record.
  const memo = new Map<string, string | null>();
  const busy = new Set<string>();
  const refKey = (ref: string): string => {
    if (inP.has(ref)) return personMap.get(ref) ?? `new:${ref}`;
    if (inF.has(ref)) return famMap.get(ref) ?? `new:${ref}`;
    if (inR.has(ref)) return recMatch(ref) ?? `new:${ref}`;
    return ref;
  };
  const nodeEq = (a: Node, b: Node): boolean =>
    a.tag === b.tag && (a.value ?? '') === (b.value ?? '') && (a.ref === undefined) === (b.ref === undefined)
    && (a.ref === undefined || refKey(a.ref) === b.ref) && a.children.length === b.children.length && a.children.every((c, i) => nodeEq(c, b.children[i]));
  const contains = (a: Node, b: Node): boolean =>
    a.tag === b.tag && (!b.value || a.value === b.value) && (b.ref === undefined || (a.ref !== undefined && refKey(a.ref) === b.ref))
    && b.children.every((bc) => a.children.some((ac) => contains(ac, bc)));
  const recMatch = (id: string): string | null => {
    if (memo.has(id)) return memo.get(id)!;
    if (busy.has(id)) return null;
    busy.add(id);
    const r = inR.get(id)!;
    const hit = existing.records.find((e) => e.tag === r.tag && (e.value ?? '') === (r.value ?? '') && e.units.length === r.units.length && r.units.every((u, i) => nodeEq(u.node, e.units[i].node)));
    busy.delete(id);
    memo.set(id, hit?.id ?? null);
    return hit?.id ?? null;
  };

  const details: Detail[] = [];
  const acts = new Map<string, Act>();
  let ignored = 0;
  const add = (d: Detail, a: Act) => { details.push(d); acts.set(d.key, a); };

  function unitDetails(owner: 'person' | 'family', inId: string, exId: string, ownerName: string, inUnits: Unit[], exUnits: Unit[], living?: string) {
    inUnits.forEach((u, i) => {
      const n = u.node;
      if (n.tag === 'CHAN') { ignored++; return; }
      if (exUnits.some((x) => nodeEq(n, x.node))) return;
      const key = `${owner}:${inId}:${i}@${exId}`;      // the key names who it is about: an answer can't be used for anyone else
      const same = exUnits.map((x, ix) => ({ x, ix })).filter(({ x }) => x.node.tag === n.tag);
      const richer = same.find(({ x }) => contains(n, x.node));
      const base = { key, ownerKind: owner, ownerId: inId, ownerName, label: labelOf(n.tag), incoming: summary(n), target: exId } as const;
      const act = (replaceIndex?: number, merge?: true, parts?: true): Act => ({ t: 'unit', owner, existingId: exId, unit: u, replaceIndex, ...(merge ? { merge } : {}), ...(parts ? { parts } : {}) });
      if (owner === 'person' && living !== 'deceased' && makesDeceased(n)) {
        add({ ...base, kind: 'death', existing: richer ? summary(richer.x.node) : undefined, choices: ['add', 'skip'], suggested: null }, act(richer?.ix));
      } else if (n.tag === 'NAME') {
        const k = nameKey(n.value ?? '');
        const mate = same.find(({ x }) => nameKey(x.node.value ?? '') === k);
        if (!mate) add({ ...base, kind: 'new', choices: ['add', 'skip'], suggested: 'add' }, act());
        else {
          // The same name, however its slashes and spaces were written: compare the parts, not the spelling.
          const missing = n.children.filter((c) => !mate.x.node.children.some((e) => nodeEq(c, e)));
          if (missing.length === 0) return;
          const clash = missing.some((c) => NAME_PARTS_ONCE.has(c.tag) && mate.x.node.children.some((e) => e.tag === c.tag));
          const withParts = (nd: Node, parts: Node[]) => `${summary(nd)} (${parts.map((c) => `${PART_WORDS[c.tag] ?? c.tag.toLowerCase()} ${c.value ?? ''}`.trim()).join(', ')})`;
          if (clash) add({ ...base, kind: 'conflict', existing: withParts(mate.x.node, mate.x.node.children.filter((c) => PART_WORDS[c.tag])), incoming: withParts(n, n.children.filter((c) => PART_WORDS[c.tag])), choices: ['both', 'replace', 'skip'], suggested: null }, act(mate.ix, undefined, true));
          else add({ ...base, kind: 'more', existing: summary(mate.x.node), incoming: withParts(n, missing), choices: ['add', 'skip'], suggested: 'add' }, act(mate.ix, true));
        }
      } else if (richer) {
        add({ ...base, kind: 'more', existing: summary(richer.x.node), choices: ['add', 'skip'], suggested: 'add' }, act(richer.ix));
      } else if (SINGLE.has(n.tag) && same.length) {
        const sex = n.tag === 'SEX';
        add({ ...base, kind: 'conflict', existing: summary(same[0].x.node), choices: sex ? ['skip', 'replace'] : ['both', 'replace', 'skip'], suggested: sex ? 'skip' : 'both' }, act(same[0].ix));
      } else add({ ...base, kind: 'new', choices: ['add', 'skip'], suggested: 'add' }, act());
    });
  }

  for (const p of incoming.people) {
    const e = personMap.get(p.id);
    if (!e) continue;
    const ex = exP.get(e)!;
    unitDetails('person', p.id, e, personOf(ex).name, p.units, ex.units, personOf(ex).living);
  }

  const linkSummary = (c: ChildLink) => [c.link, child(c.pedi ?? { tag: '', children: [] }, 'PHRASE')?.value].filter(Boolean).join(': ');
  const extras = (c: ChildLink) => [...(c.pedi?.children ?? []), ...c.onPerson, ...c.onFamily];
  const familyName = (f: StoredFamily, t: StoredTree) => f.partners.map((p) => nameOf(t, p.personId)).join(' and ') || 'this family';
  for (const f of incoming.families) {
    const e = famMap.get(f.id);
    if (!e) continue;
    const ef = exF.get(e)!;
    const fname = familyName(ef, existing);
    unitDetails('family', f.id, e, fname, f.units, ef.units);
    for (const l of f.partners) {
      const pid = personMap.get(l.personId);
      if (pid && !ef.partners.some((x) => x.personId === pid)) {
        add({ key: `link:${f.id}/${l.personId}:0@${e}`, ownerKind: 'link', ownerId: `${f.id}/${l.personId}`, ownerName: fname, target: e, kind: 'new', label: 'Partner', incoming: nameOf(existing, pid), choices: ['add', 'skip'], suggested: 'add' },
          { t: 'link-new', familyId: e, kind: 'partner', link: l });
      }
    }
    for (const c of f.children) {
      const pid = personMap.get(c.personId);
      if (!pid) continue;
      const ec = ef.children.find((x) => x.personId === pid);
      const base = { key: `link:${f.id}/${c.personId}:0@${e}/${pid}`, ownerKind: 'link', ownerId: `${f.id}/${c.personId}`, ownerName: fname, target: `${e}/${pid}`, label: 'Parent link', incoming: linkSummary(c) } as const;
      if (!ec) {
        add({ ...base, kind: 'new', label: 'Child', incoming: nameOf(existing, pid), choices: ['add', 'skip'], suggested: 'add' }, { t: 'link-new', familyId: e, kind: 'child', link: c });
      } else if (c.link !== 'not-stated' && c.link !== ec.link) {
        const stated = ec.link !== 'not-stated';
        add({ ...base, kind: stated ? 'conflict' : 'more', existing: stated ? linkSummary(ec) : undefined,
          choices: stated ? ['skip', 'replace'] : ['add', 'skip'], suggested: stated ? 'skip' : 'add' }, { t: 'link-set', familyId: e, personId: pid, link: c, mode: stated ? 'replace' : 'merge' });
      } else {
        const a = extras(c), b = extras(ec);
        const fresh = a.filter((n) => !b.some((m) => nodeEq(n, m)));            // what the file says that the tree doesn't
        if (fresh.length) {
          add({ ...base, kind: 'more', existing: linkSummary(ec), incoming: `${linkSummary(c)} (adds ${fresh.map((n) => labelOf(n.tag).toLowerCase()).join(', ')})`,
            choices: ['add', 'skip'], suggested: 'add' }, { t: 'link-set', familyId: e, personId: pid, link: c, mode: 'merge' });
        }
      }
    }
  }

  const unmarried = incoming.families.filter((f) => {
    if (f.partners.length !== 2 || coupleStatusOf(f) !== 'not-stated') return false;
    const e = famMap.get(f.id);
    return !e || coupleStatusOf(exF.get(e)!) === 'not-stated';
  }).map((f) => ({
    incomingId: f.id, label: familyName(f, incoming),
    // the tick is about this couple as matched: if either partner (or the family) is matched to someone else, it is a different question
    key: `${f.id}@${famMap.get(f.id) ?? 'new'}:${f.partners.map((p) => personMap.get(p.personId) ?? `new-${p.personId}`).join('+')}`,
  }));

  // Records nothing points to (not even the header) are added too, unless the tree already has an equal one.
  const pointed = new Set<string>();
  const walk = (n: Node) => { if (n.ref !== undefined) pointed.add(n.ref); n.children.forEach(walk); };
  const walkAll = (ns: Node[]) => ns.forEach(walk);
  [...incoming.header, ...incoming.people.flatMap((p) => p.units), ...incoming.families.flatMap((f) => f.units), ...incoming.records.flatMap((r) => r.units)].forEach((u) => walk(u.node));
  for (const f of incoming.families) for (const l of [...f.partners, ...f.children]) { walkAll(l.onFamily); walkAll(l.onPerson); if ('pedi' in l && l.pedi) walk(l.pedi); }
  const unattached = incoming.records.filter((r) => !pointed.has(r.id) && !recMatch(r.id));

  return { pm, personMap, unanswered, duplicates, famMap, details, acts, ignored, unmarried, unattached, recMatch, refKey };
}

export function buildReview(existing: StoredTree, incoming: StoredTree, problems: Problem[], matches: Record<string, string> = {}): Review {
  const A = analyze(existing, incoming, matches);
  const questions: Question[] = A.pm.filter((m) => m.result === 'ask').map((m) => {
    const [a, b] = m.candidates;
    return {
      incomingId: m.incomingId, name: nameOf(incoming, m.incomingId), context: contextOf(incoming, m.incomingId),
      candidates: m.candidates.map((c) => ({ ...c, name: nameOf(existing, c.personId), context: contextOf(existing, c.personId) })),
      likely: a && (!b || a.score > b.score) ? a.personId : null,
      answer: A.personMap.has(m.incomingId) ? (A.personMap.get(m.incomingId) ?? 'new') : null,
    };
  });
  const autoMatches: AutoMatch[] = A.pm.filter((m) => m.result === 'same').map((m) => ({
    incomingId: m.incomingId, name: nameOf(incoming, m.incomingId), existingId: m.candidates[0].personId,
    existingName: nameOf(existing, m.candidates[0].personId), context: contextOf(existing, m.candidates[0].personId),
    choice: A.personMap.get(m.incomingId) ?? 'new',
  }));
  const newPeople = incoming.people.filter((p) => A.personMap.get(p.id) === null)
    .map((p) => ({ incomingId: p.id, name: personOf(p).name, context: contextOf(incoming, p.id) }));
  const newFamilies = [...A.famMap.values()].filter((v) => v === null).length;
  const out: Problem[] = [...problems, ...A.duplicates.map((message) => ({ line: 0, message }))];
  const r: Review = {
    questions, autoMatches, details: A.details, newPeople, newFamilies, unattachedRecords: A.unattached.length,
    unmarried: A.unmarried, problems: out, ignoredChangeDates: A.ignored, nothingNew: false,
  };
  r.nothingNew = questions.length === 0 && r.details.length === 0 && newPeople.length === 0 && newFamilies === 0 && r.unattachedRecords === 0;
  return r;
}

/** Next free number with the file's letter. On an empty tree, the file's own ids are kept. Never an id a pointer already uses. */
export function idAllocator(existing: StoredTree, incoming: StoredTree, reserved: readonly string[] = []): IdAllocator {
  const keep = isEmpty(existing) && reserved.length === 0;
  const used = new Set<string>([...reserved, ...[...existing.people, ...existing.families, ...existing.records].map((x) => x.id)]);
  const dangling = (n: Node) => { if (n.dangling && n.value) used.add(n.value.replace(/@/g, '')); n.children.forEach(dangling); };
  const all = (t: StoredTree) => [...t.header, ...t.people.flatMap((p) => p.units), ...t.families.flatMap((f) => f.units), ...t.records.flatMap((r) => r.units)];
  [existing, incoming].forEach((t) => all(t).forEach((u) => dangling(u.node)));
  for (const t of [existing, incoming]) for (const f of t.families) for (const l of [...f.partners, ...f.children]) {
    [...l.onFamily, ...l.onPerson].forEach(dangling);
    if ('pedi' in l && l.pedi) dangling(l.pedi);
  }
  const memo = new Map<string, string>();
  return (_kind, xref) => {
    const had = memo.get(xref);
    if (had) return had;
    let id = xref;
    if (!keep) {
      const letter = /^[A-Za-z_]*/.exec(xref)![0] || 'X';
      let top = 0;
      for (const u of used) { const m = new RegExp(`^${letter}(\\d+)$`).exec(u); if (m) top = Math.max(top, Number(m[1])); }
      id = `${letter}${top + 1}`;
    }
    used.add(id); memo.set(xref, id);
    return id;
  };
}

/** The same content whatever order an object's keys come in (PostgreSQL's JSONB reorders them); lists keep their order. */
const canon = (v: unknown): string =>
  JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : x));
const same = (a: unknown, b: unknown) => canon(a) === canon(b);
const union = (x: Node[], y: Node[]) => [...x, ...y.filter((n) => !x.some((m) => same(m, n)))];
/** Adds what the file knows to a parent link. A stated relationship is only ever changed by choosing Replace. */
function mergeChild(cur: ChildLink, inc: ChildLink): ChildLink {
  const take = cur.link === 'not-stated' && inc.link !== 'not-stated';
  let pedi = take ? (inc.pedi ?? cur.pedi) : cur.pedi;
  if (!take && cur.pedi && inc.pedi && inc.link === cur.link) pedi = { ...cur.pedi, children: union(cur.pedi.children, inc.pedi.children) };
  else if (!take && !cur.pedi && inc.pedi && inc.link === cur.link) pedi = inc.pedi;
  const out: ChildLink = { ...cur, link: take ? inc.link : cur.link, onFamily: union(cur.onFamily, inc.onFamily), onPerson: union(cur.onPerson, inc.onPerson) };
  if (pedi) out.pedi = pedi; else delete out.pedi;
  return out;
}

export function applyImport(existing: StoredTree, incoming: StoredTree, d: Decisions, ids: IdAllocator): StoredTree {
  const A = analyze(existing, incoming, d.matches);
  if (A.unanswered.length) throw new Error('Please answer every question about who is the same person.');
  if (A.duplicates.length) throw new Error(A.duplicates[0]);
  for (const det of A.details) {
    const c = d.details[det.key];      // the suggestion is only what the screen shows first: a row nobody answered is never applied
    if (c === undefined) throw new Error(`Please answer the question about ${det.ownerName}: ${det.label}.`);
    if (!det.choices.includes(c)) throw new Error(`"${c}" isn't a choice for ${det.label}.`);
  }
  const known = new Set(A.details.map((x) => x.key));
  for (const k of Object.keys(d.details)) if (!known.has(k)) throw new Error('An answer is no longer part of this review (the match it was given for changed). Please review again.');
  const okMarried = new Map(A.unmarried.map((u) => [u.key, u.incomingId]));
  for (const k of d.markMarried) if (!okMarried.has(k)) throw new Error('A marriage was ticked for a couple that is no longer one of the couples this file leaves without a marriage. Please review again.');

  const W = structuredClone(existing);
  const empty = isEmpty(existing);
  const inP = new Set(incoming.people.map((p) => p.id)), inF = new Set(incoming.families.map((f) => f.id));
  const inR = new Map(incoming.records.map((r) => [r.id, r]));
  const needed = new Set<string>(empty ? incoming.records.map((r) => r.id) : A.unattached.map((r) => r.id));
  const tags = new Set<string>();
  const pid = (id: string) => A.personMap.get(id) ?? ids('INDI', id);
  const fid = (id: string) => A.famMap.get(id) ?? ids('FAM', id);
  const rid = (id: string) => { const m = A.recMatch(id); if (m) return m; needed.add(id); return ids('other', id); };
  const tr = (n: Node): Node => {
    tags.add(n.tag);
    const o: Node = { tag: n.tag, children: n.children.map(tr) };
    if (n.value !== undefined) o.value = n.value;
    if (n.dangling) o.dangling = true;
    if (n.ref !== undefined) o.ref = inP.has(n.ref) ? pid(n.ref) : inF.has(n.ref) ? fid(n.ref) : inR.has(n.ref) ? rid(n.ref) : n.ref;
    return o;
  };
  const trUnit = (u: Unit): Unit => ({ node: tr(u.node), dialect: u.dialect });
  const trPartner = (l: PartnerLink): PartnerLink => ({ ...l, personId: pid(l.personId), onFamily: l.onFamily.map(tr), onPerson: l.onPerson.map(tr) });
  const trChild = (l: ChildLink): ChildLink => {
    const o: ChildLink = { ...l, personId: pid(l.personId), onFamily: l.onFamily.map(tr), onPerson: l.onPerson.map(tr) };
    if (l.pedi) o.pedi = tr(l.pedi); else delete o.pedi;
    return o;
  };

  if (empty) { W.header = incoming.header.map(trUnit); W.schema = structuredClone(incoming.schema); }

  for (const p of incoming.people) {
    if (A.personMap.get(p.id) === null) W.people.push({ id: ids('INDI', p.id), placeholder: p.placeholder, units: p.units.map(trUnit) });
  }
  for (const f of incoming.families) {
    const e = A.famMap.get(f.id);
    if (e === null || e === undefined) {
      W.families.push({ id: fid(f.id), units: f.units.map(trUnit), partners: f.partners.map(trPartner), children: f.children.map(trChild) });
    } else {
      const target = W.families.find((x) => x.id === e)!;       // new people in a family the tree already has come with their links
      for (const l of f.partners) if (A.personMap.get(l.personId) === null) target.partners.push(trPartner(l));
      for (const c of f.children) if (A.personMap.get(c.personId) === null) target.children.push(trChild(c));
    }
  }

  const replaced = new Set<string>();
  for (const det of A.details) {
    const choice = d.details[det.key];
    if (choice === 'skip') continue;
    const a = A.acts.get(det.key)!;
    if (a.t === 'unit') {
      const owner = a.owner === 'person' ? W.people.find((x) => x.id === a.existingId)! : W.families.find((x) => x.id === a.existingId)!;
      const u = trUnit(a.unit);
      const slot = a.replaceIndex === undefined ? undefined : `${a.owner}:${a.existingId}:${a.replaceIndex}`;
      if (a.parts && a.replaceIndex !== undefined && choice === 'replace') {
        const cur = owner.units[a.replaceIndex].node;                       // replace only the parts that disagree; everything else stays
        for (const c of u.node.children) {
          const at = NAME_PARTS_ONCE.has(c.tag) ? cur.children.findIndex((e) => e.tag === c.tag) : -1;
          if (at >= 0) cur.children[at] = c; else if (!cur.children.some((e) => same(c, e))) cur.children.push(c);
        }
      } else if (a.merge && a.replaceIndex !== undefined) {
        const cur = owner.units[a.replaceIndex].node;                       // keep the tree's own spelling, add the parts it lacked
        const have = new Set(cur.children.map(canon));
        cur.children.push(...u.node.children.filter((c) => !have.has(canon(c))));
      } else if (a.replaceIndex !== undefined && (choice === 'add' || choice === 'replace') && !replaced.has(slot!)) {
        owner.units[a.replaceIndex] = u;
        replaced.add(slot!);                                                // a second answer for the same place is added beside it, never over it
      } else owner.units.push(u);
    } else if (a.t === 'link-new') {
      const fam = W.families.find((x) => x.id === a.familyId)!;
      if (a.kind === 'partner') fam.partners.push(trPartner(a.link as PartnerLink)); else fam.children.push(trChild(a.link as ChildLink));
    } else {
      const fam = W.families.find((x) => x.id === a.familyId)!;
      const i = fam.children.findIndex((x) => x.personId === a.personId);
      const inc = trChild(a.link);
      if (a.mode === 'replace') {
        const cur = fam.children[i];                                       // the relationship changes; notes already recorded stay
        const out: ChildLink = { ...cur, link: inc.link, onFamily: union(cur.onFamily, inc.onFamily), onPerson: union(cur.onPerson, inc.onPerson) };
        if (inc.pedi) out.pedi = inc.pedi; else delete out.pedi;
        fam.children[i] = out;
      }
      else fam.children[i] = mergeChild(fam.children[i], inc);
    }
  }

  const dialect: Dialect = [...incoming.people, ...incoming.families, ...incoming.records].flatMap((x) => x.units)[0]?.dialect ?? '7.0';
  for (const id of d.markMarried.map((k) => okMarried.get(k)!)) {
    const fam = W.families.find((x) => x.id === fid(id))!;
    fam.units.push({ node: { tag: 'MARR', value: 'Y', children: [] }, dialect });
  }

  // Records come along with what points to them, and may point to more.
  const done = new Map<string, StoredRecord>();
  for (let next = [...needed].find((i) => !done.has(i)); next !== undefined; next = [...needed].find((i) => !done.has(i))) {
    const r = inR.get(next)!;
    done.set(next, { id: ids('other', next), tag: r.tag, ...(r.value !== undefined ? { value: r.value } : {}), units: r.units.map(trUnit), dialect: r.dialect });
  }
  for (const r of incoming.records) if (done.has(r.id)) W.records.push(done.get(r.id)!);

  if (!empty) for (const s of incoming.schema) if (tags.has(s.tag) && !W.schema.some((x) => x.tag === s.tag)) W.schema.push({ ...s });
  return W;
}

export type { StoredPerson };
