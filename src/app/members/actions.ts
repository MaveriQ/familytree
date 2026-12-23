'use server';

import { isRole, roleWithArticle, type Role } from '@/server/access';
import { inviteSender } from '@/server/auth/invite-sender';
import { AccessError } from '@/server/errors';
import { cancelInvitation, changeRole, inviteMember, normaliseEmail, removeMember, resendInvitation } from '@/server/dal/members';
import { asMember } from '@/server/dal/session';
import { assertCan, Forbidden } from '@/server/dal/tree';

type Done = { message: string } | { error: string };

/** Runs one owner-only change. The permission is checked first, so a refusal never depends on how sign-in is configured. */
async function run(work: Parameters<typeof asMember<string>>[0]): Promise<Done> {
  try {
    return { message: await asMember(async (d, m) => { assertCan(m, 'members'); return work(d, m); }) };
  } catch (e) {
    if (e instanceof Forbidden || e instanceof AccessError) return { error: e.message };
    console.error('members action failed:', e instanceof Error ? e.message : e);   // the email service, or the network
    return { error: "The invitation couldn't be sent just now. Try again in a minute." };
  }
}

export async function invite(name: string, email: string, role: string, person?: string): Promise<Done> {
  if (!isRole(role)) return { error: 'Choose a role.' };
  return run(async (d, m) => {
    await inviteMember(d, m, { name, email, role, person: typeof person === 'string' ? person : undefined }, await inviteSender());
    return `Invitation sent to ${normaliseEmail(email)}.`;
  });
}
export async function sendAgain(id: string): Promise<Done> {
  return run(async (d, m) => `Invitation sent to ${await resendInvitation(d, m, id, await inviteSender())} again.`);
}
export async function cancelInvite(id: string): Promise<Done> {
  // Cancelling must work even when the email service is not configured, so the sender is only built if it is needed.
  const lazy = { send: async () => { throw new Error('not used'); }, revoke: async (i: string) => (await inviteSender()).revoke(i) };
  return run(async (d, m) => { await cancelInvitation(d, m, id, lazy); return 'Invitation cancelled.'; });
}
export async function setRole(id: string, role: string): Promise<Done> {
  if (!isRole(role)) return { error: 'Choose a role.' };
  return run(async (d, m) => {
    const name = await changeRole(d, m, id, role as Role);
    return `${name} is now ${role === 'viewer' ? 'view-only' : roleWithArticle(role)}.`;
  });
}
export async function remove(id: string): Promise<Done> {
  return run(async (d, m) => `${await removeMember(d, m, id)} has been removed.`);
}
