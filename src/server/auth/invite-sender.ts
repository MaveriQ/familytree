import { randomUUID } from 'node:crypto';
import { AccessError } from '../errors';
import { authMode } from './mode';

/** Sends and withdraws the invitation email. The app's own invitation decides access; this is only the email and its link. */
export interface InviteSender {
  send(email: string, expiresInDays: number): Promise<string>;
  /** Withdraws an invitation. Already accepted or already revoked counts as done; any other failure is thrown so it can be retried. */
  revoke(invitationId: string): Promise<void>;
}

interface ClerkInvitations {
  createInvitation(p: { emailAddress: string; redirectUrl: string; expiresInDays: number; notify: boolean; ignoreExisting: boolean }): Promise<{ id: string }>;
  revokeInvitation(id: string): Promise<unknown>;
}

export function clerkInviteSender(client: { invitations: ClerkInvitations }, appUrl: string): InviteSender {
  return {
    async send(emailAddress, expiresInDays) {
      const inv = await client.invitations.createInvitation({
        emailAddress, redirectUrl: new URL('/sign-up', appUrl).toString(), expiresInDays, notify: true, ignoreExisting: true,
      });
      return inv.id;
    },
    async revoke(id) {
      try { await client.invitations.revokeInvitation(id); }
      catch (e) {
        const status = (e as { status?: number }).status;
        if (status === 400 || status === 404) return;   // already accepted or already revoked
        throw e;
      }
    },
  };
}

/** For tests: contacts nobody. */
export const testInviteSender: InviteSender = {
  async send() { return `test-inv-${randomUUID()}`; },
  async revoke() { /* nothing was sent */ },
};

export async function inviteSender(): Promise<InviteSender> {
  const mode = authMode();
  if (mode === 'test') return testInviteSender;
  if (mode === 'off') throw new AccessError("Sign-in is not set up, so invitations can't be sent.");
  const appUrl = process.env.FAMILY_APP_URL;
  if (!appUrl) throw new AccessError('FAMILY_APP_URL is not set, so invitations would have nowhere to send people.');
  const { clerkClient } = await import('@clerk/nextjs/server');
  return clerkInviteSender(await clerkClient(), appUrl);
}
