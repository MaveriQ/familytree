'use server';

import { SubmittedForApproval } from '@/server/dal/action';
import { markDeceased } from '@/server/dal/living';
import { asMember } from '@/server/dal/session';
import { Forbidden } from '@/server/dal/tree';

export async function markSelectedDeceased(ids: string[], based: number): Promise<{ message: string; stale?: true }> {
  try {
    const res = await asMember((d, m) => markDeceased(d, m, ids, based));
    if ('stale' in res) return { message: 'The list changed while you were looking at it. Here is the updated list.', stale: true };
    const n = new Set(ids).size;
    return { message: `Marked ${n} ${n === 1 ? 'person' : 'people'} as deceased` };
  } catch (e) {
    if (e instanceof SubmittedForApproval) return { message: e.message };
    if (e instanceof Forbidden) return { message: e.message };
    throw e;
  }
}
