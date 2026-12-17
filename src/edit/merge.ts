import { personOf } from '@/gedcom/derive';
import type { Node, StoredTree } from '@/gedcom/node';
import { introducesCycle } from './relative';

export class MergeConflict extends Error {}

function structural(value: unknown): string {
  return JSON.stringify(value, (_key, item) => item && typeof item === 'object' && !Array.isArray(item)
    ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) : item);
}

/** Combine an unambiguous pair. Existing imported data and reference types are preserved. */
export function combinePeople(before: StoredTree, survivor: string, source: string): StoredTree {
  const next = structuredClone(before);
  const keep = next.people.find((p) => p.id === survivor);
  const drop = next.people.find((p) => p.id === source);
  if (!keep || !drop || keep === drop) throw new MergeConflict('Choose two different people.');
  const left = personOf(keep);
  const right = personOf(drop);
  if (left.living !== right.living) throw new MergeConflict('Resolve the difference in living status before merging.');
  if (left.sex !== right.sex && left.sex !== 'unknown' && right.sex !== 'unknown') {
    throw new MergeConflict('Resolve the different recorded sexes before merging.');
  }
  if (introducesCycle(before, survivor, source) || introducesCycle(before, source, survivor)) {
    throw new MergeConflict('The two entries are connected as ancestor and descendant.');
  }
  if (left.sex === 'unknown' && right.sex !== 'unknown') {
    const leftSex = keep.units.findIndex((u) => u.node.tag === 'SEX');
    const rightSex = drop.units.find((u) => u.node.tag === 'SEX');
    if (rightSex && leftSex >= 0) {
      const old = keep.units[leftSex].node;
      const replacement = structuredClone(rightSex);
      const oldKeys = new Set(replacement.node.children.map(structural));
      replacement.node.children.push(...old.children.filter((node) => !oldKeys.has(structural(node))));
      keep.units[leftSex] = replacement;
    }
  }
  const recorded = new Map<string, number>();
  for (const entry of keep.units) recorded.set(structural(entry), (recorded.get(structural(entry)) ?? 0) + 1);
  for (const entry of drop.units) {
    const key = structural(entry);
    const count = recorded.get(key) ?? 0;
    if (count) recorded.set(key, count - 1);
    else if (entry.node.tag === 'SEX' && keep.units.some((u) => u.node.tag === 'SEX')) {
      const current = keep.units.find((u) => u.node.tag === 'SEX')!;
      const children = new Set(current.node.children.map(structural));
      current.node.children.push(...entry.node.children.filter((node) => !children.has(structural(node))));
    } else keep.units.push(entry);
  }
  keep.placeholder = keep.placeholder && drop.placeholder;
  for (const family of next.families) {
    for (const partner of family.partners) if (partner.personId === source) partner.personId = survivor;
    for (const child of family.children) if (child.personId === source) child.personId = survivor;
    if (new Set(family.partners.map((p) => p.personId)).size !== family.partners.length) {
      throw new MergeConflict('These entries are partners in the same family.');
    }
    const combined = family.children.filter((child) => child.personId === survivor);
    if (combined.length > 1) {
      if (structural(combined[0]) !== structural(combined[1])) throw new MergeConflict('The shared child links contain different information.');
      let seen = false;
      family.children = family.children.filter((child) => {
        if (child.personId !== survivor) return true;
        if (seen) return false;
        seen = true;
        return true;
      });
    }
  }
  if (next.families.filter((f) => f.children.some((c) => c.personId === survivor && c.link === 'birth')).length > 1) {
    throw new MergeConflict('Resolve the separate birth families before merging.');
  }
  const changedFamilies = new Set(before.families.filter((f) => f.partners.some((p) => p.personId === source)).map((f) => f.id));
  for (const family of next.families.filter((f) => changedFamilies.has(f.id) && f.partners.length === 2)) {
    const pair = family.partners.map((p) => p.personId).sort().join('/');
    if (next.families.some((other) => other.id !== family.id &&
      other.partners.map((p) => p.personId).sort().join('/') === pair)) {
      throw new MergeConflict('The merge would leave two separate families with the same partners.');
    }
  }
  next.people = next.people.filter((p) => p.id !== source);
  function remap(node: Node) {
    if (node.ref === source) node.ref = survivor;
    node.children.forEach(remap);
  }
  for (const entry of [...next.header, ...next.people.flatMap((p) => p.units), ...next.families.flatMap((f) => f.units), ...next.records.flatMap((r) => r.units)]) remap(entry.node);
  for (const family of next.families) {
    for (const link of [...family.partners, ...family.children]) {
      link.onFamily.forEach(remap);
      link.onPerson.forEach(remap);
    }
    for (const link of family.children) if (link.pedi) remap(link.pedi);
  }
  return next;
}
