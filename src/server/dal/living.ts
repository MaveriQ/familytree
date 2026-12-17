import type { Kysely } from 'kysely';
import type { Database } from '@/db/schema';
import { personOf } from '@/gedcom/derive';
import type { Dialect, Unit } from '@/gedcom/node';
import { contextOf, nameOf } from '@/import/review';
import type { Member } from '../access';
import { latestActionId, readSnapshot, StaleError, withAction } from './action';
import { assertCan, loadStored, saveStored } from './tree';

export interface LivingRow { id: string; name: string; context: string; status: 'living' | 'not-sure' }

/** Everyone not known to be deceased, with the moment the list was read (to catch a list that is out of date). */
export async function listNotDeceased(d: Kysely<Database>, member: Member): Promise<{ rows: LivingRow[]; based: number }> {
  assertCan(member, 'edit');
  const { stored, based } = await readSnapshot(d, async (tx) => ({ stored: await loadStored(tx), based: await latestActionId(tx) }));
  const rows = stored.people.map((p) => ({ p, v: personOf(p) })).filter(({ v }) => v.living !== 'deceased')
    .map(({ p, v }): LivingRow => ({ id: p.id, name: v.name, context: contextOf(stored, p.id), status: v.living === 'living' ? 'living' : 'not-sure' }));
  return { rows, based };
}

const isEmptyDeath = (u: Unit) => u.node.tag === 'DEAT' && !u.node.value && u.node.children.length === 0;

/** One action: a confirmed death for each person. Shows their details to view-only members. */
export async function markDeceased(d: Kysely<Database>, member: Member, ids: string[], based: number): Promise<{ actionId: number } | { stale: true }> {
  assertCan(member, 'edit');
  const want = [...new Set(ids)];
  try {
    return await withAction(d, member, { kind: 'mark-deceased', summary: 'Marked people as deceased' }, async (tx, actionId) => {
      const before = await loadStored(tx);
      const after = structuredClone(before);
      let n = 0;
      for (const id of want) {
        const p = after.people.find((x) => x.id === id);
        if (!p) throw new Error(`There is nobody with the id ${id}.`);
        if (personOf(p).living === 'deceased') continue;
        const empty = p.units.find(isEmptyDeath);
        if (empty) empty.node.value = 'Y';
        else {
          const dialect: Dialect = p.units[0]?.dialect ?? '7.0';
          p.units.push({ node: { tag: 'DEAT', value: 'Y', children: [] }, dialect });
        }
        n++;
      }
      await saveStored(tx, before, after);
      await tx.updateTable('actions').set({ summary: `Marked ${n} ${n === 1 ? 'person' : 'people'} as deceased` }).where('id', '=', actionId).execute();
      return { actionId };
    }, { basedOn: based });
  } catch (e) {
    if (e instanceof StaleError) return { stale: true };
    throw e;
  }
}
