import type { Kysely } from 'kysely';
import type { Database } from '@/db/schema';
import { combinePeople, consolidateFamilies, MergeConflict } from '@/edit/merge';
import { personOf } from '@/gedcom/derive';
import type { StoredTree } from '@/gedcom/node';
import type { Member } from '../access';
import { AccessError, Forbidden } from '../errors';
import { latestActionId, readSnapshot, withAction } from './action';
import { assertCan, loadStored, saveStored } from './tree';

function proposal(stored: StoredTree, survivor: string, source: string) {
  try { return combinePeople(stored, survivor, source); }
  catch (error) { if (error instanceof MergeConflict) throw new AccessError(error.message); throw error; }
}

export async function reviewPersonMerge(db: Kysely<Database>, member: Member, survivor: string, source: string) {
  assertCan(member, 'merge');
  return readSnapshot(db, async (tx) => {
    const stored = await loadStored(tx);
    const next = proposal(stored, survivor, source);
    const person = (id: string) => {
      const entry = stored.people.find((p) => p.id === id)!;
      return {
        ...personOf(entry),
        facts: entry.units.filter(({ node }) => !['BAPL', 'CONL', 'ENDL', 'INIL', 'SLGC', 'SLGS'].includes(node.tag)).map(({ node }) => [node.tag, node.value, ...node.children.filter((n) => n.tag === 'DATE' || n.tag === 'PLAC').map((n) => n.value)].filter(Boolean).join(' · ')),
        families: stored.families.filter((f) => [...f.partners, ...f.children].some((link) => link.personId === id)).map((f) =>
          [...f.partners, ...f.children].filter((link) => link.personId !== id).map((link) => personOf(stored.people.find((p) => p.id === link.personId)!).name).join(', ')),
      };
    };
    return { survivor: person(survivor), source: person(source), combinedFamilies: stored.families.length - next.families.length,
      entries: next.people.find((p) => p.id === survivor)!.units.length, version: Number(await latestActionId(tx)) };
  });
}

export async function mergePerson(db: Kysely<Database>, member: Member, survivor: string, source: string, version: number) {
  assertCan(member, 'merge');
  if (member.revision === undefined) throw new Forbidden();
  if (!Number.isSafeInteger(version) || version < 1) throw new AccessError('Review the merge before saving.');
  await withAction(db, member, { kind: 'merge', summary: 'Merged duplicate people' }, async (tx) => {
    const before = await loadStored(tx);
    const next = proposal(before, survivor, source);
    await saveStored(tx, before, next);
    await tx.updateTable('tree_info').set({ start_person: survivor }).where('id', '=', 1).where('start_person', '=', source).execute();
    await tx.updateTable('members').set({ home_person: survivor }).where('home_person', '=', source).execute();
  }, { basedOn: version });
}

function familyProposal(stored: StoredTree, survivor: string, source: string) {
  try { return consolidateFamilies(stored, survivor, source); }
  catch (error) { if (error instanceof MergeConflict) throw new AccessError(error.message); throw error; }
}

export async function reviewFamilyMerge(db: Kysely<Database>, member: Member, survivor: string, source: string) {
  assertCan(member, 'merge');
  return readSnapshot(db, async (tx) => {
    const stored = await loadStored(tx);
    familyProposal(stored, survivor, source);
    const name = (id: string) => {
      const entry = stored.people.find((person) => person.id === id);
      return entry ? personOf(entry).name : 'Unknown';
    };
    return {
      version: Number(await latestActionId(tx)),
      families: [survivor, source].map((id) => {
        const entry = stored.families.find((family) => family.id === id)!;
        return {
          id, children: entry.children.map((child) => name(child.personId)),
          facts: entry.units.filter(({ node }) => !['SLGS'].includes(node.tag)).map(({ node }) =>
            [node.tag, node.value, ...node.children.filter((child) => child.tag === 'DATE' || child.tag === 'PLAC').map((child) => child.value)]
              .filter(Boolean).join(' · ')),
        };
      }),
    };
  });
}

export async function mergeFamilies(db: Kysely<Database>, member: Member, survivor: string, source: string, version: number) {
  assertCan(member, 'merge');
  if (member.revision === undefined) throw new Forbidden();
  if (!Number.isSafeInteger(version) || version < 1) throw new AccessError('Review the two families before saving.');
  await withAction(db, member, { kind: 'merge', summary: 'Combined duplicate family records' }, async (tx) => {
    const before = await loadStored(tx);
    await saveStored(tx, before, familyProposal(before, survivor, source));
  }, { basedOn: version });
}
