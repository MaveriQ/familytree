import type { Kysely } from 'kysely';
import type { Database } from '@/db/schema';
import { combinePeople, MergeConflict } from '@/edit/merge';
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
    return { survivor: person(survivor), source: person(source), entries: next.people.find((p) => p.id === survivor)!.units.length, version: Number(await latestActionId(tx)) };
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
  }, { basedOn: version });
}
