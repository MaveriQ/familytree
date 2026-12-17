import { childrenOf, familiesAsChild, partnersOf, siblingsOf } from '@/domain/tree';
import type { ParentLink, Tree } from '@/domain/types';

export interface Fold { key: string; ofPerson: string; familyId: string; link: ParentLink; people: string[]; label: string }
export interface Pill { personId: string; side: 'above' | 'below'; text: string }
export interface FocusMembers {
  rows: Map<string, -2 | -1 | 0 | 1>;  // every person shown, exactly once
  row0: string[];                      // person ids and fold keys, left to right
  folds: Fold[]; pills: Pill[];
}

type Role = 'selected' | 'partner' | 'parent' | 'child' | 'sibling' | 'partnerParent' | 'grandparent' | 'partnerSibling' | 'partnerGrandparent';
const ROLE_ROW: Record<Role, -2 | -1 | 0 | 1> = {
  selected: 0, partner: 0, parent: -1, child: 1, sibling: 0, partnerParent: -1, grandparent: -2, partnerSibling: 0, partnerGrandparent: -2,
};
const FOLD_AFTER = 3;

const uniq = <T>(xs: T[]): T[] => [...new Set(xs)];
const parentsOfPerson = (tree: Tree, id: string) => uniq(familiesAsChild(tree, id).flatMap((f) => f.partners));

interface Group { key: string; ofPerson: string; familyId: string; link: ParentLink; members: string[] }

/** A person's siblings, grouped by the family each is a child of and how. Half siblings get their own group. */
function siblingGroups(tree: Tree, id: string, eligible: (c: string) => boolean): Group[] {
  const own = new Set(familiesAsChild(tree, id).map((f) => f.id));
  const parents = new Set(parentsOfPerson(tree, id));
  const groups = new Map<string, Group>();
  const taken = new Set<string>();
  for (const f of tree.families.values()) {
    if (!own.has(f.id) && !f.partners.some((p) => parents.has(p))) continue;
    for (const c of f.children) {
      if (c.personId === id || taken.has(c.personId) || !eligible(c.personId)) continue;
      taken.add(c.personId);
      const key = `siblings:${id}:${f.id}:${c.link}`;
      const g = groups.get(key) ?? { key, ofPerson: id, familyId: f.id, link: c.link, members: [] };
      g.members.push(c.personId);
      groups.set(key, g);
    }
  }
  return [...groups.values()];
}

function foldLabel(tree: Tree, people: string[]): string {
  const sexes = people.map((p) => tree.people.get(p)?.sex);
  if (sexes.some((s) => s !== 'male' && s !== 'female')) return `${people.length} siblings`;
  if (sexes.every((s) => s === 'male')) return `${people.length} brothers`;
  if (sexes.every((s) => s === 'female')) return `${people.length} sisters`;
  return `${people.length} brothers & sisters`;
}

function siblingWord(tree: Tree, people: string[]): string {
  const n = people.length;
  const sexes = people.map((p) => tree.people.get(p)?.sex);
  const plural = n !== 1;
  if (sexes.some((s) => s !== 'male' && s !== 'female')) return `${n} sibling${plural ? 's' : ''}`;
  if (sexes.every((s) => s === 'male')) return `${n} brother${plural ? 's' : ''}`;
  if (sexes.every((s) => s === 'female')) return `${n} sister${plural ? 's' : ''}`;
  return `${n} brothers & sisters`;
}

export function focusMembers(tree: Tree, selected: string, opened: Set<string>): FocusMembers {
  const partners = partnersOf(tree, selected);
  const sets: Record<Role, string[]> = {
    selected: [selected],
    partner: partners,
    parent: parentsOfPerson(tree, selected),
    child: childrenOf(tree, selected),
    sibling: siblingsOf(tree, selected),
    partnerParent: uniq(partners.flatMap((p) => parentsOfPerson(tree, p))),
    grandparent: uniq(parentsOfPerson(tree, selected).flatMap((p) => parentsOfPerson(tree, p))),
    partnerSibling: uniq(partners.flatMap((p) => siblingsOf(tree, p))),
    partnerGrandparent: uniq(partners.flatMap((p) => parentsOfPerson(tree, p)).flatMap((p) => parentsOfPerson(tree, p))),
  };
  const order: Role[] = ['selected', 'partner', 'parent', 'child', 'sibling', 'partnerParent', 'grandparent', 'partnerSibling', 'partnerGrandparent'];
  const roleOf = new Map<string, Role>();
  for (const role of order) for (const p of sets[role]) if (!roleOf.has(p)) roleOf.set(p, role);

  const candidates = new Set(roleOf.keys());
  const reasons = (p: string) => order.filter((r) => sets[r].includes(p)).length;
  const kept = (p: string) =>
    reasons(p) > 1 || partnersOf(tree, p).some((q) => q !== p && candidates.has(q));

  // Sibling groups of the selected person and of each partner, with folds.
  const folds: Fold[] = [];
  const hidden = new Set<string>();
  const shownSibs = new Map<string, string[]>(); // person -> unfolded siblings in order
  const foldKeys = new Map<string, string[]>();
  const handled = new Set<string>();
  for (const x of [selected, ...partners]) {
    const role: Role = x === selected ? 'sibling' : 'partnerSibling';
    const groups = siblingGroups(tree, x, (c) => roleOf.get(c) === role && !handled.has(c));
    const shown: string[] = [];
    const keys: string[] = [];
    for (const g of groups) {
      g.members.forEach((m) => handled.add(m));
      const keep = g.members.filter(kept);
      const rest = g.members.filter((m) => !kept(m));
      if (rest.length > FOLD_AFTER && !opened.has(g.key)) {
        folds.push({ key: g.key, ofPerson: x, familyId: g.familyId, link: g.link, people: rest, label: foldLabel(tree, rest) });
        keys.push(g.key);
        rest.forEach((m) => hidden.add(m));
        shown.push(...keep);
      } else {
        shown.push(...g.members);
      }
    }
    shownSibs.set(x, shown);
    foldKeys.set(x, keys);
  }

  const rows = new Map<string, -2 | -1 | 0 | 1>();
  for (const [p, role] of roleOf) if (!hidden.has(p)) rows.set(p, ROLE_ROW[role]);

  const row0: string[] = [];
  const put = (x: string) => { if (!row0.includes(x)) row0.push(x); };
  foldKeys.get(selected)!.forEach(put);
  shownSibs.get(selected)!.forEach(put);
  put(selected);
  for (const p of partners) {
    put(p);
    shownSibs.get(p)!.forEach(put);
    foldKeys.get(p)!.forEach(put);
  }

  // Pills for relatives that are neither shown nor folded.
  const accounted = (p: string) => rows.has(p) || hidden.has(p);
  const pills: Pill[] = [];
  for (const p of rows.keys()) {
    if (p === selected) continue;
    const parents = parentsOfPerson(tree, p).filter((q) => !accounted(q));
    const sibs = siblingsOf(tree, p).filter((q) => !accounted(q));
    const above: string[] = [];
    if (parents.length) above.push(parents.length === 1 ? 'parent' : 'parents');
    if (sibs.length) above.push(siblingWord(tree, sibs));
    if (above.length) pills.push({ personId: p, side: 'above', text: `▲ ${above.join(' and ')}` });
    const ps = partnersOf(tree, p).filter((q) => !accounted(q));
    const kids = childrenOf(tree, p).filter((q) => !accounted(q));
    const below: string[] = [];
    if (ps.length) below.push(ps.length === 1 ? 'partner' : `${ps.length} partners`);
    if (kids.length) below.push(kids.length === 1 ? '1 child' : `${kids.length} children`);
    if (below.length) pills.push({ personId: p, side: 'below', text: `▼ ${below.join(' and ')}` });
  }

  return { rows, row0, folds, pills };
}
