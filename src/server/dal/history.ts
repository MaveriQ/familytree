import { sql, type Kysely } from 'kysely';
import type { Database } from '@/db/schema';
import type { Member } from '../access';
import { accessFor } from '../access';
import { assertCan } from './tree';
import { LEGACY_ADD_SUMMARY, legacyAddSummaries } from './legacy-add-history';
import { EDIT_SUMMARY, editSummaries } from './history-edit-names';

export interface HistoryEntry { actionId: number; at: Date; memberName: string; approvedBy: string | null; kind: string; summary: string; informationSource: string | null; changes: number; reversedBy: number | null }

const entries = (d: Kysely<Database>) => d.selectFrom('actions').innerJoin('members', 'members.id', 'actions.member_id').leftJoin('change_proposals as proposal', 'proposal.action_id', 'actions.id')
  .leftJoin('members as reviewer', 'reviewer.id', 'proposal.reviewer').select([
  'reviewer.name as approvedBy', 'actions.id as actionId', 'actions.at as at', 'members.name as memberName', 'actions.kind as kind', 'actions.summary as summary',
  'actions.information_source as informationSource',
  sql<number | null>`(select undo.id from actions undo where undo.undo_of = actions.id)`.as('reversedBy'),
  sql<number>`(select count(*) from changes c where c.action_id = actions.id)`.as('changes'),
]);

/** Fills in who or what an entry was about, where the stored wording doesn't say. */
async function describe(d: Kysely<Database>, rows: HistoryEntry[]): Promise<HistoryEntry[]> {
  const ids = (kind: string, summary: string) => rows.filter((row) => row.kind === kind && row.summary === summary).map(({ actionId }) => actionId);
  const summaries = new Map([
    ...await legacyAddSummaries(d, ids('add', LEGACY_ADD_SUMMARY)),
    ...await editSummaries(d, ids('edit', EDIT_SUMMARY)),
  ]);
  return rows.map((row) => {
    const summary = summaries.get(String(row.actionId));
    return summary ? { ...row, summary } : row;
  });
}

/** Access changes (who was invited, removed, or given another role) are listed for owners only. */
const canSeeAccess = (member: Member) => accessFor(member, { people: new Map(), families: new Map() }).can('members');

export async function listHistory(d: Kysely<Database>, member: Member, limit = 100): Promise<HistoryEntry[]> {
  assertCan(member, 'history');
  const q = entries(d);
  const rows = await (canSeeAccess(member) ? q : q.where('actions.kind', '<>', 'access')).orderBy('actions.id', 'desc').limit(limit).execute();
  return describe(d, rows);
}

/** Actions that changed this person, or their links to families, newest first. */
export async function personHistory(d: Kysely<Database>, member: Member, personId: string): Promise<HistoryEntry[]> {
  assertCan(member, 'history');
  const rows = await entries(d).where(sql<boolean>`exists (select 1 from changes c where c.action_id = actions.id and (
    (c.table_name = 'people' and c.row_key->>'id' = ${personId}) or
    (c.table_name in ('family_partners','family_children') and c.row_key->>'person_id' = ${personId})))`)
    .orderBy('actions.id', 'desc').execute();
  return describe(d, rows);
}
