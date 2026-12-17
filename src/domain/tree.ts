import type { Family, Tree, TreeData } from './types';

const uniq = <T>(xs: T[]): T[] => [...new Set(xs)];

export function toData(tree: Tree): TreeData {
  return { people: [...tree.people.values()], families: [...tree.families.values()] };
}

export function fromData(data: TreeData): Tree {
  return {
    people: new Map(data.people.map((p) => [p.id, p])),
    families: new Map(data.families.map((f) => [f.id, f])),
  };
}

export function familiesAsPartner(tree: Tree, id: string): Family[] {
  return [...tree.families.values()].filter((f) => f.partners.includes(id));
}

export function familiesAsChild(tree: Tree, id: string): Family[] {
  return [...tree.families.values()].filter((f) => f.children.some((c) => c.personId === id));
}

/** The one family that counts as the person's birth family, if there is one. */
export function birthFamily(tree: Tree, id: string): Family | null {
  const linkIn = (f: Family) => f.children.find((c) => c.personId === id)!.link;
  const fams = familiesAsChild(tree, id);
  const birth = fams.filter((f) => linkIn(f) === 'birth');
  if (birth.length > 0) return birth.length === 1 ? birth[0] : null;
  const unstated = fams.filter((f) => linkIn(f) === 'not-stated');
  return unstated.length === 1 ? unstated[0] : null;
}

export function bloodParents(tree: Tree, id: string): string[] {
  return birthFamily(tree, id)?.partners ?? [];
}

export function partnersOf(tree: Tree, id: string): string[] {
  return uniq(familiesAsPartner(tree, id).flatMap((f) => f.partners.filter((p) => p !== id)));
}

export function childrenOf(tree: Tree, id: string): string[] {
  return uniq(familiesAsPartner(tree, id).flatMap((f) => f.children.map((c) => c.personId)));
}

export function siblingsOf(tree: Tree, id: string): string[] {
  const own = familiesAsChild(tree, id);
  const parents = new Set(own.flatMap((f) => f.partners));
  const related = [...tree.families.values()].filter(
    (f) => own.includes(f) || f.partners.some((p) => parents.has(p)),
  );
  return uniq(related.flatMap((f) => f.children.map((c) => c.personId))).filter((p) => p !== id);
}

export function markCouplesMarried(tree: Tree): Tree {
  const families = new Map<string, Family>();
  for (const [k, f] of tree.families) {
    families.set(k, f.partners.length === 2 && f.coupleStatus === 'not-stated' ? { ...f, coupleStatus: 'married' } : f);
  }
  return { people: tree.people, families };
}
