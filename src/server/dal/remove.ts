import type { Kysely } from 'kysely';
import type { Database } from '@/db/schema';
import { planRemoval, type Removal } from '@/edit/remove';
import { personOf } from '@/gedcom/derive';
import type { StoredTree } from '@/gedcom/node';
import type { Member } from '../access';
import { AccessError, Forbidden } from '../errors';
import { latestActionId, readSnapshot, withAction } from './action';
import { assertCan, loadStored, saveStored } from './tree';

function proposal(tree: StoredTree, target: Removal) {
  if (!target || typeof target.person !== 'string' ||
      (target.family !== undefined && (typeof target.family !== 'string' || !['child', 'partner'].includes(target.link ?? ''))) ||
      (target.family === undefined && target.link !== undefined)) throw new AccessError('Choose a person or family link.');
  try { return planRemoval(tree, target); }
  catch (error) { if (error instanceof Error) throw new AccessError(error.message); throw error; }
}

export async function reviewRemoval(db: Kysely<Database>, member: Member, target: Removal) {
  assertCan(member, 'edit');
  return readSnapshot(db, async (tx) => {
    const before = await loadStored(tx);
    const { families } = proposal(before, target);
    const name = (id: string) => {
      const entry = before.people.find((person) => person.id === id);
      return entry ? personOf(entry).name : 'Unknown';
    };
    return {
      person: name(target.person),
      families: before.families.filter((entry) => families.includes(entry.id)).map((entry) => ({
        id: entry.id,
        parents: entry.partners.map((link) => name(link.personId)),
        children: entry.children.map((link) => name(link.personId)),
      })),
      version: Number(await latestActionId(tx)),
    };
  });
}

export async function removeFromTree(db: Kysely<Database>, member: Member, target: Removal, version: number) {
  assertCan(member, 'edit');
  if (member.revision === undefined) throw new Forbidden();
  if (!Number.isSafeInteger(version) || version < 1) throw new AccessError('Review the change first.');
  await withAction(db, member, { kind: 'remove', summary: 'Removed a person or family link' }, async (tx) => {
    const before = await loadStored(tx);
    const { next } = proposal(before, target);
    await saveStored(tx, before, next);
    if (!target.family) await tx.updateTable('tree_info').set({ start_person: next.people[0]?.id ?? null })
      .where('id', '=', 1).where('start_person', '=', target.person).execute();
  }, { basedOn: version });
}
