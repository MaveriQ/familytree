import { coupleStatusOf, personOf } from '@/gedcom/derive';
import type { Node, StoredFamily, StoredTree } from '@/gedcom/node';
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
  const familyIds = new Map<string, string>();
  const changedFamilies = new Set(before.families.filter((f) => f.partners.some((p) => p.personId === source)).map((f) => f.id));
  const pair = (family: StoredFamily) => JSON.stringify(family.partners.map((partner) => partner.personId).sort());
  const groups = new Map<string, StoredFamily[]>();
  for (const family of next.families.filter((f) => f.partners.length === 2)) {
    const id = pair(family);
    const entries = groups.get(id) ?? [];
    groups.set(id, [...entries, family]);
  }
  for (const entries of groups.values()) {
    if (entries.length < 2 || !entries.some((family) => changedFamilies.has(family.id))) continue;
    const retained = entries.find((family) => !changedFamilies.has(family.id)) ?? entries[0];
    for (const other of entries.filter((family) => family !== retained)) {
      combineFamilyRows(retained, other);
      familyIds.set(other.id, retained.id);
    }
  }
  next.families = next.families.filter((family) => !familyIds.has(family.id));
  if (next.families.filter((f) => f.children.some((c) => c.personId === survivor && c.link === 'birth')).length > 1) {
    throw new MergeConflict('Resolve the separate birth families before merging.');
  }
  next.people = next.people.filter((p) => p.id !== source);
  remapReferences(next, new Map([[source, survivor], ...familyIds]));
  return next;
}

export function consolidateFamilies(before: StoredTree, survivor: string, source: string): StoredTree {
  const next = structuredClone(before);
  const retained = next.families.find((family) => family.id === survivor);
  const other = next.families.find((family) => family.id === source);
  if (!retained || !other || retained === other || retained.partners.length !== 2 || other.partners.length !== 2 ||
      !retained.partners.every((partner) => other.partners.some((entry) => entry.personId === partner.personId))) {
    throw new MergeConflict('Choose two different families with the same two partners.');
  }
  combineFamilyRows(retained, other);
  next.families = next.families.filter((family) => family !== other);
  remapReferences(next, new Map([[source, survivor]]));
  return next;
}

function remapReferences(next: StoredTree, ids: ReadonlyMap<string, string>) {
  function remap(node: Node) {
    if (node.ref && ids.has(node.ref)) node.ref = ids.get(node.ref);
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
}

function appendMissing<T>(target: T[], incoming: T[]) {
  const counts = new Map<string, number>();
  for (const item of target) counts.set(structural(item), (counts.get(structural(item)) ?? 0) + 1);
  for (const item of incoming) {
    const key = structural(item);
    const count = counts.get(key) ?? 0;
    if (count) counts.set(key, count - 1);
    else target.push(item);
  }
}

function combineFamilyRows(retained: StoredFamily, other: StoredFamily) {
  const left = coupleStatusOf(retained);
  const right = coupleStatusOf(other);
  if (left !== right && left !== 'not-stated' && right !== 'not-stated') {
    throw new MergeConflict('These families disagree on whether the couple was married.');
  }
  appendMissing(retained.units, other.units);
  for (const partner of other.partners) {
    const equivalent = retained.partners.find((entry) => entry.personId === partner.personId)!;
    if (equivalent.dialect !== partner.dialect && (partner.onFamily.length || partner.onPerson.length)) {
      throw new MergeConflict('The duplicate partner links contain details in different GEDCOM versions.');
    }
    appendMissing(equivalent.onFamily, partner.onFamily);
    appendMissing(equivalent.onPerson, partner.onPerson);
  }
  for (const child of other.children) {
    const existing = retained.children.find((entry) => entry.personId === child.personId);
    if (!existing) retained.children.push(child);
    else if (structural(existing) !== structural(child)) {
      throw new MergeConflict('The duplicate families record different information on the same child link.');
    }
  }
}
