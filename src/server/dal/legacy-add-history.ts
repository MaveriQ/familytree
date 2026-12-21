import { sql, type Kysely } from 'kysely';
import type { Database } from '@/db/schema';
import { coupleStatusOf, personOf } from '@/gedcom/derive';
import type { Unit } from '@/gedcom/node';

export const LEGACY_ADD_SUMMARY = 'Added or linked a relative';

interface FamilyMember {
  id: string;
  role: 'partner' | 'child';
  added: boolean;
  units: Unit[] | null;
}

interface LegacyAdd {
  actionId: string;
  created: string | null;
  requested: string | null;
  family: string | null;
  hasFamilyChanges: boolean;
  units: Unit[] | null;
  members: FamilyMember[];
}

function describe(row: LegacyAdd): string | null {
  if (!row.family) return row.created && !row.hasFamilyChanges ? 'Added the first person' : null;

  const added = row.members.filter((member) => member.added);
  const subject = row.created ?? row.requested ?? (added.length === 1 ? added[0].id : null);
  const relative = added.find((member) => member.id === subject);
  if (!relative) return null;

  const others = row.members.filter((member) => member.id !== subject);
  const newlyLinked = others.filter((member) => member.added);
  // When the clicked person was not recorded, describe the actual family links.
  const counterparts = newlyLinked.length === 1 ? newlyLinked : others;
  const namesOf = (members: FamilyMember[]) => {
    const names = members.flatMap(({ id, units }) => units ? [personOf({ id, units, placeholder: false }).name] : []);
    return names.length ? new Intl.ListFormat('en').format(names) : '';
  };
  const partnerNames = namesOf(counterparts.filter(({ role }) => role === 'partner'));
  const childNames = namesOf(counterparts.filter(({ role }) => role === 'child'));

  const relationships: string[] = [];
  if (relative.role === 'child') {
    if (partnerNames) relationships.push(`child of ${partnerNames}`);
    else if (childNames) relationships.push(`sibling of ${childNames}`);
  } else {
    if (partnerNames && row.units) {
      const status = coupleStatusOf({ id: row.family, units: row.units, partners: [], children: [] });
      relationships.push(`${status === 'married' ? 'spouse' : 'partner'} of ${partnerNames}`);
    }
    if (childNames) relationships.push(`parent of ${childNames}`);
  }
  return relationships.length ? `${row.created ? 'Added' : 'Linked'} ${relationships.join(' and ')}` : null;
}

/** Read the audit snapshots as they stood at each action, including links and names changed later. */
export async function legacyAddSummaries(d: Kysely<Database>, actionIds: number[]): Promise<Map<string, string>> {
  if (!actionIds.length) return new Map();

  const { rows } = await sql<LegacyAdd>`
    with targets as (
      select unnest(${actionIds}::bigint[]) as id
    ), affected as (
      select c.action_id, min(c.row_key->>'family_id') as family_id
      from changes c join targets t on t.id = c.action_id
      where c.table_name in ('family_children', 'family_partners')
      group by c.action_id
      having count(distinct c.row_key->>'family_id') = 1
    ), latest_links as (
      select distinct on (a.action_id, c.table_name, c.row_key)
        a.action_id, c.table_name, c.row_key, c.after,
        (c.action_id = a.action_id and c.before is null) as added
      from affected a join changes c on c.row_key->>'family_id' = a.family_id
      where c.table_name in ('family_children', 'family_partners') and c.action_id <= a.action_id
      order by a.action_id, c.table_name, c.row_key, c.action_id desc, c.id desc
    )
    select t.id as "actionId", a.family_id as family,
      exists(select 1 from changes c where c.action_id = t.id and
        c.table_name in ('families', 'family_children', 'family_partners')) as "hasFamilyChanges",
      (select min(c.row_key->>'id') from changes c
       where c.action_id = t.id and c.table_name = 'people' and c.before is null and c.after is not null
       having count(*) = 1) as created,
      (select min(r.person_id) from editor_requests r where r.action_id = t.id having count(*) = 1) as requested,
      (select c.after->'units' from changes c
       where c.table_name = 'families' and c.row_key->>'id' = a.family_id and c.action_id <= t.id
       order by c.action_id desc, c.id desc limit 1) as units,
      coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', l.row_key->>'person_id', 'added', l.added,
          'role', case when l.table_name = 'family_partners' then 'partner' else 'child' end,
          'units', (select c.after->'units' from changes c
                    where c.table_name = 'people' and c.row_key->>'id' = l.row_key->>'person_id' and c.action_id <= t.id
                    order by c.action_id desc, c.id desc limit 1)) order by l.after->>'position', l.row_key->>'person_id')
        from latest_links l where l.action_id = t.id and l.after is not null
      ), '[]'::jsonb) as members
    from targets t left join affected a on a.action_id = t.id
  `.execute(d);
  const summaries = new Map<string, string>();
  for (const row of rows) {
    const summary = describe(row);
    if (summary) summaries.set(String(row.actionId), summary);
  }
  return summaries;
}
