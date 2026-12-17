import type { Kysely } from 'kysely';
import type { Database } from '@/db/schema';
import { rankName } from '@/edit/search';
import { storedToTree } from '@/gedcom/derive';
import type { Node } from '@/gedcom/node';
import { accessFor, type Member } from '../access';
import { storedFor } from '../redact';
import { readSnapshot } from './action';
import { assertCan, loadStored } from './tree';

function nameTerms(node: Node): string[] {
  const children = node.children.filter((child) =>
    ['TRAN', 'FONE', 'ROMN', 'GIVN', 'SURN', 'NICK', 'NPFX', 'NSFX', 'SPFX'].includes(child.tag));
  return [node.value ?? '', ...children.flatMap(nameTerms)];
}

export async function findPeople(db: Kysely<Database>, member: Member, query: string, page = 0) {
  assertCan(member, 'read');
  if (typeof query !== 'string' || query.length > 160 || !query.trim() ||
      !Number.isSafeInteger(page) || page < 0 || page > 1000) return { results: [], more: false };
  const stored = await readSnapshot(db, loadStored);
  const access = accessFor(member, storedToTree(stored));
  const visible = storedFor(access, stored, 'include');
  const tree = storedToTree(visible);
  const hits = visible.people.flatMap((record) => {
    const person = tree.people.get(record.id)!;
    const terms = access.see(record.id) === 'basic' ? [person.name] :
      [person.name, ...record.units.filter((unit) => unit.node.tag === 'NAME').flatMap((unit) => nameTerms(unit.node))];
    const score = terms.reduce((max, term) => Math.max(max, rankName(term, query)), 0);
    return score ? [{ id: person.id, name: person.name, score }] : [];
  }).sort((a, b) => b.score - a.score || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));

  const offset = page * 20;
  const results = hits.slice(offset, offset + 20).map(({ id, name }) => {
    const parents = new Set<string>();
    const partners = new Set<string>();
    for (const family of tree.families.values()) {
      if (family.children.some((child) => child.personId === id)) family.partners.forEach((p) => parents.add(p));
      if (family.partners.includes(id)) family.partners.filter((p) => p !== id).forEach((p) => partners.add(p));
    }
    const names = (ids: Set<string>) => [...ids].flatMap((personId) => {
      const person = tree.people.get(personId);
      return person ? [person.name] : [];
    });
    return { id, name, parents: names(parents), partners: names(partners) };
  });
  return { results, more: hits.length > offset + 20 };
}
