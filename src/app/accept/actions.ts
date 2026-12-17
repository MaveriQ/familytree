'use server';

import { redirect } from 'next/navigation';
import { joinAsVisitor } from '@/server/dal/member';
import type { Waiting } from '@/server/dal/members';

/**
 * The one action open to someone who is not yet a member: join the invitation they were shown. Returns only when it was refused;
 * on success it goes to the front page.
 */
export async function acceptMyInvitation(invitationId: string, revision: number): Promise<{ error: string; current: Waiting | null }> {
  const refused = await joinAsVisitor({ id: invitationId, revision });
  if (!refused) redirect('/');
  return refused;
}
