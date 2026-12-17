import { vi } from 'vitest';
import { currentIdentity, verifiedEmails } from '@/server/auth/identity';

/**
 * Who the mocked sign-in reports. A test file using this must start with `vi.mock('@/server/auth/identity')`.
 * `signInAs(null)` is a visitor who is signed out.
 */
export function signInAs(userId: string | null, emails: string[] = []): void {
  vi.mocked(currentIdentity).mockResolvedValue(userId ? { userId } : null);
  vi.mocked(verifiedEmails).mockResolvedValue(emails);
}
