import type { CoupleStatus, Family, Person, Sex, Tree } from '@/domain/types';
import type { Node, StoredFamily, StoredPerson, StoredTree } from './node';

const SEXES: Record<string, Sex> = { M: 'male', F: 'female', X: 'other', U: 'unknown' };
export const cleanName = (s: string) => s.replace(/\//g, ' ').replace(/\s+/g, ' ').trim();
export const isPlaceholderName = (name: string) => /^(father|mother) of\b/i.test(name);
const isY = (n: Node) => n.value?.trim().toUpperCase() === 'Y';
const nodes = (units: { node: Node }[]) => units.map((u) => u.node);

function livingOf(ns: Node[]): Person['living'] {
  const deceased =
    ns.some((c) => c.tag === 'DEAT' && (isY(c) || c.children.some((x) => x.tag === 'DATE' || x.tag === 'PLAC'))) ||
    ns.some((c) => c.tag === 'BURI' || c.tag === 'CREM');
  if (deceased) return 'deceased';
  if (ns.some((c) => c.tag === 'NO' && c.value?.trim().toUpperCase() === 'DEAT')) return 'living';
  return 'not-sure';
}

/** Name, sex and living status are always worked out from the stored lines, never stored twice. */
export function personOf(p: StoredPerson): Person {
  const ns = nodes(p.units);
  const names = ns.filter((c) => c.tag === 'NAME').map((c) => cleanName(c.value ?? '')).filter(Boolean);
  const sex = SEXES[(ns.find((c) => c.tag === 'SEX')?.value ?? '').trim().toUpperCase()] ?? 'unknown';
  const name = names[0] ?? 'Unknown';
  return { id: p.id, name, otherNames: names.slice(1), sex, living: livingOf(ns), placeholder: p.placeholder && isPlaceholderName(name) };
}

export function coupleStatusOf(f: StoredFamily): CoupleStatus {
  const ns = nodes(f.units);
  if (ns.some((c) => c.tag === 'MARR' && (isY(c) || c.children.length > 0))) return 'married';
  if (ns.some((c) => c.tag === 'NO' && c.value?.trim().toUpperCase() === 'MARR')) return 'not-married';
  return 'not-stated';
}

export function storedToTree(s: StoredTree): Tree {
  const people = new Map(s.people.map((p) => [p.id, personOf(p)]));
  const families = new Map<string, Family>(s.families.map((f) => [f.id, {
    id: f.id, partners: f.partners.map((p) => p.personId),
    children: f.children.map((c) => ({ personId: c.personId, link: c.link })), coupleStatus: coupleStatusOf(f),
  }]));
  return { people, families };
}
