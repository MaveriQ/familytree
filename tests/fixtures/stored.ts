import { readFileSync } from 'node:fs';
import { defaultSex } from './families';
import { coupleStatusOf } from '@/gedcom/derive';
import { parseGedcom } from '@/gedcom/parse';
import { toStored } from '@/gedcom/store';
import type { Node, StoredTree, Unit } from '@/gedcom/node';
import { applyImport, buildReview, idAllocator, type Decisions, type Review } from '@/import/review';
import { file551 } from './gedcom-text';

/** Nodes from GEDCOM-style lines such as '2 DATE 1961'. The first line's level is the base. A pointer value becomes a ref. */
export function nodesFromLines(lines: string[]): Node[] {
  const out: Node[] = [];
  const stack: Node[] = [];
  const base = Number(lines[0].trim().split(/\s+/)[0]);
  for (const raw of lines) {
    const m = /^\s*(\d+)\s+(\S+)(?: (.*))?$/.exec(raw)!;
    const level = Number(m[1]) - base;
    const n: Node = { tag: m[2], children: [] };
    const v = m[3];
    if (v !== undefined) { if (/^@[^@\s]+@$/.test(v)) n.ref = v.replace(/@/g, ''); else n.value = v; }
    stack.length = level;
    stack[level] = n;
    if (level === 0) out.push(n); else stack[level - 1].children.push(n);
  }
  return out;
}
const units = (ns: Node[]): Unit[] => ns.map((node) => ({ node, dialect: '7.0' as const }));
const person = (s: StoredTree, id: string) => s.people.find((p) => p.id === id)!;

/** Replaces the first unit with this tag by one with these child lines (or adds it). */
export function setUnit(s: StoredTree, id: string, tag: string, ...childLines: string[]): void {
  const p = person(s, id);
  const node: Node = { tag, children: childLines.length ? nodesFromLines(childLines) : [] };
  const i = p.units.findIndex((u) => u.node.tag === tag);
  if (i >= 0) p.units[i] = { node, dialect: p.units[i].dialect }; else p.units.push(...units([node]));
}
export function addUnit(s: StoredTree, id: string, ...lines: string[]): void { person(s, id).units.push(...units(nodesFromLines(lines))); }
export function addNameChild(s: StoredTree, id: string, line: string): void {
  person(s, id).units.find((u) => u.node.tag === 'NAME')!.node.children.push(...nodesFromLines([line]));
}
export function declareTag(s: StoredTree, tag: string): void { s.schema.push({ tag, uri: 'https://example.org/x' }); }
export function setChildLink(s: StoredTree, id: string, link: 'birth' | 'adopted' | 'foster' | 'not-stated'): void {
  for (const f of s.families) for (const c of f.children) if (c.personId === id) { c.link = link; c.pedi = undefined; }
}
export function addFamilyUnit(s: StoredTree, familyId: string, ...lines: string[]): void {
  s.families.find((f) => f.id === familyId)!.units.push(...units(nodesFromLines(lines)));
}
export function familyOf(s: StoredTree, personId: string): string {
  return s.families.find((f) => f.partners.some((p) => p.personId === personId))!.id;
}

const fromFile = (f: string) => toStored(parseGedcom(readFileSync(`tests/fixtures/${f}`, 'utf8'))).stored;
export const sample = fromFile('sample.ged');
export const second = fromFile('second.ged');

/** A tree holding one person with this name and sex (M, F). Their id is X1. */
export function onePerson(name: string, sex: 'M' | 'F', id = 'X1'): StoredTree {
  return { header: [], schema: [], families: [], records: [], people: [{ id, placeholder: false,
    units: units(nodesFromLines([`1 NAME ${name}`, `1 SEX ${sex}`])) }] };
}
export function withExtraPerson(t: StoredTree, p: { id: string; name: string; sex: 'M' | 'F' }): StoredTree {
  const c = structuredClone(t);
  c.people.push(...onePerson(p.name, p.sex, p.id).people);
  return c;
}

const first = (t: StoredTree, who: string) => t.people.find((p) => p.id === who || nameOfStored(p).startsWith(who))!;
const nameOfStored = (p: StoredTree['people'][number]) => (p.units.find((u) => u.node.tag === 'NAME')?.node.value ?? '').replace(/\//g, '').trim();
export const idOf = (t: StoredTree, firstName: string) => first(t, firstName).id;

/** Adds lines (a line may hold several, separated by newlines) as one unit on a person, found by id or first name. */
export function withUnit(t: StoredTree, who: string, ...lines: string[]): StoredTree {
  const c = structuredClone(t);
  first(c, who).units.push(...units(nodesFromLines(lines.flatMap((l) => l.split('\n')))));
  return c;
}
export function withUnitOnFamily(t: StoredTree, familyId: string, ...lines: string[]): StoredTree {
  const c = structuredClone(t);
  addFamilyUnit(c, familyId, ...lines.flatMap((l) => l.split('\n')));
  return c;
}
/** Adds couples to an existing tree: id -> two names (each becomes a person with that name as id, unless one is there). */
export function withFamilies(t: StoredTree, specs: Record<string, string[]>): StoredTree {
  const c = structuredClone(t);
  for (const [id, names] of Object.entries(specs)) {
    for (const n of names) {
      if (!c.people.some((p) => p.id === n)) {
        const sex = defaultSex(n) === 'female' ? 'F' : 'M';
        c.people.push({ id: n, placeholder: false, units: units(nodesFromLines([`1 NAME ${n} /Test/`, `1 SEX ${sex}`])) });
      }
    }
    c.families.push({ id, units: [], children: [], partners: names.map((n, i) => ({ personId: n, tag: i === 0 ? 'HUSB' : 'WIFE', onFamily: [], onPerson: [], dialect: '7.0' })) });
  }
  return c;
}
export function withPhrase(t: StoredTree, personId: string, phrase: string): StoredTree {
  const c = structuredClone(t);
  for (const f of c.families) for (const l of f.children) {
    if (l.personId === personId) l.pedi = { tag: 'PEDI', value: 'birth', children: [{ tag: 'PHRASE', value: phrase, children: [] }] };
  }
  return c;
}
export const familyStatus = (t: StoredTree, familyId: string) => coupleStatusOf(t.families.find((f) => f.id === familyId)!);
export const birthDates = (t: StoredTree) => t.people.filter((p) => p.units.some((u) => u.node.tag === 'BIRT' && u.node.children.some((c) => c.tag === 'DATE'))).length;

const store = (text: string) => toStored(parseGedcom(text)).stored;
export const richSecond = store(file551(
  '0 @I1@ INDI', '1 NAME Ali /Test/', '1 SEX M', '1 BIRT', '2 DATE 1950', '2 SOUR @S1@', '3 PAGE 4', '1 NOTE @N1@',
  '0 @I2@ INDI', '1 NAME Bea /Test/', '1 SEX F', '1 OCCU Nurse', '2 SOUR @S1@',
  '0 @S1@ SOUR', '1 TITL A register', '0 @N1@ NOTE a shared note'));
export const twoCitations = store(file551(
  '0 @I1@ INDI', '1 NAME Cy /Test/', '1 SEX M', '1 BIRT', '2 DATE 1950', '2 SOUR @S1@', '1 DEAT Y', '2 SOUR @S1@',
  '0 @S1@ SOUR', '1 TITL One register', '0 @N5@ NOTE alone'));

/** Plays the person who answers: each question gets its likeliest candidate. The app itself never does this. */
export function answersFor(existing: StoredTree, incoming: StoredTree): Record<string, string> {
  return Object.fromEntries(buildReview(existing, incoming, []).questions.map((q) => [q.incomingId, q.likely!]));
}
export function allSuggested(review: Review, matches: Record<string, string>): Decisions {
  return { matches, details: Object.fromEntries(review.details.map((d) => [d.key, d.suggested ?? 'add'])), markMarried: [] };
}
export function allSuggestedFor(existing: StoredTree, incoming: StoredTree): Decisions {
  const m = answersFor(existing, incoming);
  return allSuggested(buildReview(existing, incoming, [], m), m);
}
export const applyAll = (existing: StoredTree, incoming: StoredTree) =>
  applyImport(existing, incoming, allSuggestedFor(existing, incoming), idAllocator(existing, incoming));
