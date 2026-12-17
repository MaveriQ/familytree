import type { Node, StoredTree } from '@/gedcom/node';

export type Removal = { person: string; family?: string; link?: 'child' | 'partner' };

export function planRemoval(before: StoredTree, target: Removal) {
  const next = structuredClone(before);
  const person = next.people.find((entry) => entry.id === target.person);
  if (!person) throw new Error('That person is no longer available.');
  const families = next.families.filter((family) =>
    [...family.partners, ...family.children].some((link) => link.personId === target.person));
  const subject = target.family ? families.filter((family) => family.id === target.family) : families;
  if (target.family && subject.length !== 1) throw new Error('That family link is no longer available.');
  const removedFamilies: string[] = [];
  for (const family of subject) {
    const partner = family.partners.find((entry) => entry.personId === target.person);
    const child = family.children.find((entry) => entry.personId === target.person);
    if (target.family && !(target.link === 'partner' ? partner : child)) throw new Error('Choose an existing relationship.');
    if (partner && target.link !== 'child') {
      if (family.units.length || partner.onFamily.length || partner.onPerson.length) {
        throw new Error('This partner link has recorded details. Review those details before removing it.');
      }
      family.partners = family.partners.filter((entry) => entry !== partner);
    }
    if (child && target.link !== 'partner') {
      if (child.pedi || child.onFamily.length || child.onPerson.length) {
        throw new Error('This child link has recorded details. Review those details before removing it.');
      }
      family.children = family.children.filter((entry) => entry !== child);
    }
    if (!family.partners.length && !family.children.length) {
      if (family.units.length) throw new Error('This family has recorded facts. Review them before removing its last member.');
      removedFamilies.push(family.id);
    }
  }
  next.families = next.families.filter((family) => !removedFamilies.includes(family.id));
  const removed = new Set(removedFamilies);
  if (!target.family) {
    next.people = next.people.filter((entry) => entry.id !== target.person);
    removed.add(target.person);
  }
  const referenced = (node: Node): boolean => (!!node.ref && removed.has(node.ref)) || node.children.some(referenced);
  const units = [...next.header, ...next.people.flatMap((p) => p.units), ...next.families.flatMap((f) => f.units), ...next.records.flatMap((r) => r.units)];
  const metadata = next.families.flatMap((family) => [
    ...family.partners.flatMap((link) => [...link.onFamily, ...link.onPerson]),
    ...family.children.flatMap((link) => [...link.onFamily, ...link.onPerson, ...(link.pedi ? [link.pedi] : [])]),
  ]);
  if (units.some((unit) => referenced(unit.node)) || metadata.some(referenced)) {
    throw new Error('Another record still refers to this entry. Review its references before removing it.');
  }
  return { next, families: subject.map(({ id }) => id) };
}
