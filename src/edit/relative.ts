import type { ParentLink } from '@/domain/types';
import type { ChildLink, StoredFamily, StoredTree } from '@/gedcom/node';

export type Relationship = 'parent' | 'sibling' | 'spouse' | 'child';

export function introducesCycle(tree: StoredTree, parent: string, child: string): boolean {
  const pending = [child];
  const seen = new Set<string>();
  while (pending.length) {
    const id = pending.pop()!;
    if (id === parent) return true;
    if (seen.has(id)) continue;
    seen.add(id);
    for (const family of tree.families) {
      if (family.partners.some((partner) => partner.personId === id)) {
        pending.push(...family.children.map((link) => link.personId));
      }
    }
  }
  return false;
}

export function childrenIn(tree: StoredTree, id: string): StoredFamily[] {
  return tree.families.filter((family) => family.children.some((child) => child.personId === id));
}

export const childLink = (personId: string, link: ParentLink): ChildLink => ({
  personId, link, dialect: '7.0', onFamily: [], onPerson: [],
});

export const PARENT_LINKS: readonly ParentLink[] = ['not-stated', 'birth', 'adopted', 'foster'];

export const PARENT_LINK_LABELS: Record<ParentLink, string> = {
  'not-stated': 'Not stated', birth: 'Birth', adopted: 'Adopted', foster: 'Foster',
};
