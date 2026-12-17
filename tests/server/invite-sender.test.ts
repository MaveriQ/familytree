import { expect, test, vi } from 'vitest';
import { clerkInviteSender } from '@/server/auth/invite-sender';

test('Clerk is asked to email a 14-day invitation that lands on the sign-up page', async () => {
  const createInvitation = vi.fn().mockResolvedValue({ id: 'inv_1' });
  const s = clerkInviteSender({ invitations: { createInvitation, revokeInvitation: vi.fn() } } as never, 'http://127.0.0.1:3000');
  expect(await s.send('sam@example.com', 14)).toBe('inv_1');
  expect(createInvitation).toHaveBeenCalledWith({ emailAddress: 'sam@example.com', redirectUrl: 'http://127.0.0.1:3000/sign-up', expiresInDays: 14, notify: true, ignoreExisting: true });
});
test('revoking an invitation Clerk no longer has is not an error; a network failure is', async () => {
  const gone = Object.assign(new Error('already accepted'), { status: 400 });
  const s = clerkInviteSender({ invitations: { createInvitation: vi.fn(), revokeInvitation: vi.fn().mockRejectedValueOnce(gone).mockRejectedValueOnce(new Error('ECONNRESET')) } } as never, 'http://127.0.0.1:3000');
  await expect(s.revoke('inv_1')).resolves.toBeUndefined();
  await expect(s.revoke('inv_2')).rejects.toThrow('ECONNRESET');
});
