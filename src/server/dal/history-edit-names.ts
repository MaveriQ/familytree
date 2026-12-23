import { sql, type Kysely } from 'kysely';
import type { Database } from '@/db/schema';
import { personOf } from '@/gedcom/derive';
import type { Unit } from '@/gedcom/node';

export const EDIT_SUMMARY = 'Edited family tree details';

/**
 * Whose details each edit changed: the person, or both partners when it was the couple's own record.
 * Read from the audit snapshots, so older entries are named too, each as the name stood after that edit.
 */
export async function editSummaries(d: Kysely<Database>, actionIds: number[]): Promise<Map<string, string>> {
  if (!actionIds.length) return new Map();
  const { rows } = await sql<{ actionId: string; personId: string; units: Unit[] }>`
    with edited as (
      select c.action_id, c.row_key->>'id' as person_id from changes c
      where c.action_id = any(${actionIds}::bigint[]) and c.table_name = 'people'
      union
      select c.action_id, partner.person_id from changes c
      cross join lateral (
        select distinct on (p.row_key) p.row_key->>'person_id' as person_id, p.after from changes p
        where p.table_name = 'family_partners' and p.row_key->>'family_id' = c.row_key->>'id' and p.action_id <= c.action_id
        order by p.row_key, p.action_id desc, p.id desc
      ) partner
      where c.action_id = any(${actionIds}::bigint[]) and c.table_name = 'families' and partner.after is not null
    )
    select e.action_id as "actionId", e.person_id as "personId", named.units
    from edited e
    cross join lateral (
      select n.after->'units' as units from changes n
      where n.table_name = 'people' and n.row_key->>'id' = e.person_id and n.action_id <= e.action_id and n.after is not null
      order by n.action_id desc, n.id desc limit 1
    ) named
    order by e.action_id, (select p.after->>'position' from changes p where p.table_name = 'family_partners'
      and p.row_key->>'person_id' = e.person_id and p.action_id <= e.action_id order by p.action_id desc, p.id desc limit 1), e.person_id
  `.execute(d);

  const names = new Map<string, string[]>();
  for (const { actionId, personId, units } of rows) {
    const key = String(actionId);
    names.set(key, [...names.get(key) ?? [], personOf({ id: personId, units, placeholder: false }).name]);
  }
  return new Map([...names].map(([id, who]) => [id, `${EDIT_SUMMARY} for ${new Intl.ListFormat('en').format(who)}`]));
}
