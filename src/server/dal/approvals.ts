import { sql, type Kysely } from 'kysely';
import type { Database } from '@/db/schema';
import type { Member } from '../access';
import { AccessError, Forbidden } from '../errors';
import { latestActionId, recordAction, withMemberLock, type ActionInfo } from './action';
import { changedFields, liveRow, origins, rebaseDelta, trackContributions, writeDelta, type Delta } from './contributions';

export async function proposalsFor(db: Kysely<Database>, member: Member, ownerQueue: boolean) {
  if (ownerQueue ? member.role !== 'owner' : member.role !== 'editor') throw new Forbidden();
  const query = db.selectFrom('change_proposals as p').innerJoin('members as m', 'm.id', 'p.member_id')
    .selectAll('p').select('m.name as author');
  const rows = await (ownerQueue ? query.where('p.status', '=', 'pending') : query
    .where('p.member_id', '=', member.id).where('p.revision', '=', member.revision ?? 0))
    .orderBy('p.id', 'desc').execute();
  return Promise.all(rows.map(async (row) => {
    const patch = row.patch as Delta[];
    const fields = changedFields(patch);
    if (row.status !== 'pending' && row.status !== 'stale') return { ...row, fields };
    const current = new Map<string, unknown>();
    for (const entry of patch) {
      const live = await liveRow(db, entry);
      for (const field of changedFields([{ ...entry, before: entry.before, after: live }])) {
        current.set(field.path, field.after);
      }
    }
    return { ...row, fields: fields.map((field) => ({ ...field,
      current: current.has(field.path) ? current.get(field.path) : field.before,
    })) };
  }));
}

export async function proposalsForRecord(db: Kysely<Database>, member: Member, personId: string, familyId?: string) {
  if (member.role !== 'editor') throw new Forbidden();
  return db.selectFrom('change_proposals').select(['id', 'status', 'summary'])
    .where('member_id', '=', member.id).where('revision', '=', member.revision ?? 0)
    .where(sql<boolean>`exists (select 1 from jsonb_array_elements(patch) entry
      where (entry->>'table' = 'people' and entry->'key'->>'id' = ${personId})
        or entry->'key'->>'person_id' = ${personId}
        or (${familyId ?? null}::text is not null and (
          (entry->>'table' = 'families' and entry->'key'->>'id' = ${familyId ?? null})
          or entry->'key'->>'family_id' = ${familyId ?? null}
        )))`)
    .orderBy('id', 'desc').limit(5).execute();
}

export async function pendingCount(db: Kysely<Database>, member: Member) {
  if (member.role !== 'owner') return 0;
  const row = await db.selectFrom('change_proposals').select(({ fn }) => fn.countAll().as('count'))
    .where('status', '=', 'pending').executeTakeFirstOrThrow();
  return Number(row.count);
}

export async function decideProposal(db: Kysely<Database>, owner: Member, id: number, approve: boolean, reason: string) {
  if (owner.role !== 'owner') throw new Forbidden();
  if (!Number.isSafeInteger(id) || id < 1 || typeof approve !== 'boolean' || typeof reason !== 'string' || reason.length > 400) {
    throw new AccessError('Choose a proposal and enter a reason of up to 400 characters.');
  }
  return withMemberLock(db, owner, async (tx) => {
    const proposal = await tx.selectFrom('change_proposals').selectAll().where('id', '=', id).executeTakeFirst();
    if (!proposal) throw new AccessError('That proposal is unavailable.');
    if (proposal.status !== 'pending') return proposal.status;
    const finish = async (status: 'approved' | 'declined' | 'stale', actionId?: number) => {
      await tx.updateTable('change_proposals').set({ status, reviewer: owner.id, reason: reason.trim() || null,
        decided_at: new Date(), action_id: actionId ?? null }).where('id', '=', id).execute();
      return status;
    };
    if (!approve) return finish('declined');
    const editor = await tx.selectFrom('members').select(['status', 'role', 'revision'])
      .where('id', '=', proposal.member_id).executeTakeFirst();
    if (editor?.status !== 'active' || editor.role !== 'editor' || editor.revision !== proposal.revision) return finish('stale');
    const patch = proposal.patch as Delta[];
    const fields = changedFields(patch);
    const tracked = await origins(tx, fields);
    if (fields.some(({ path }) => Number(tracked.get(path)?.changed_at ?? 0) > Number(proposal.baseline))) return finish('stale');
    const structural = proposal.summary === 'Added a source citation' || patch.some((row) => row.table.startsWith('family_') || row.table === 'tree_info' ||
      (!row.after || !row.before) && row.table !== 'records');
    if (structural && Number(await latestActionId(tx)) !== Number(proposal.baseline)) return finish('stale');
    const rebased = await rebaseDelta(tx, patch);
    if (!rebased?.length) return finish('stale');
    return recordAction(tx, proposal.member_id, {
      kind: proposal.kind as ActionInfo['kind'], summary: proposal.summary,
      informationSource: proposal.source ?? undefined, undoOf: proposal.undo_of ?? undefined,
    }, async (locked, actionId) => {
      await writeDelta(locked, rebased);
      await trackContributions(locked, proposal.member_id, actionId, rebased, proposal.kind === 'undo');
      return finish('approved', actionId);
    });
  });
}
