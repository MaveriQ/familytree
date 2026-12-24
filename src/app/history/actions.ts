'use server';

import { decideProposal } from '@/server/dal/approvals';
import { asMember } from '@/server/dal/session';
import { AccessError, Forbidden } from '@/server/errors';

export async function reviewProposal(id: number, approve: boolean, reason: string, confirmed: boolean) {
  try {
    if (approve && confirmed !== true) throw new AccessError('Confirm that you have reviewed the effects of approval.');
    const status = await asMember((db, owner) => decideProposal(db, owner, id, approve, reason));
    return { status };
  } catch (error) {
    if (error instanceof Forbidden || error instanceof AccessError) return { error: error.message };
    throw error;
  }
}
