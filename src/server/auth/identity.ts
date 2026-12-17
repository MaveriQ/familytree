import { auth, currentUser } from '@clerk/nextjs/server';
import { cookies } from 'next/headers';
import { authMode, isTestDatabase } from './mode';

export const TEST_USER_COOKIE = 'familytree_test_user';
export const TEST_EMAIL_COOKIE = 'familytree_test_email';
const TEST_USER = /^test-[a-z0-9-]{1,40}$/;   // Clerk's own ids start with user_, so a test id can never be mistaken for one

/** Only the verified addresses of an account count for matching an invitation. Lower-cased, trimmed, no repeats. */
export function emailsOf(user: { emailAddresses: { emailAddress: string; verification: { status: string } | null }[] } | null): string[] {
  if (!user) return [];
  const out = new Set<string>();
  for (const e of user.emailAddresses) if (e.verification?.status === 'verified') out.add(e.emailAddress.trim().toLowerCase());
  return [...out];
}

/**
 * Who is signed in, or null. This is the only place that asks the sign-in provider. In test mode a cookie names the
 * user, and only when the database is one of the throwaway test databases.
 */
export async function currentIdentity(databaseName: () => Promise<string>): Promise<{ userId: string } | null> {
  const mode = authMode();
  if (mode === 'clerk') {
    const a = await auth();
    return a.isAuthenticated ? { userId: a.userId } : null;
  }
  if (mode === 'test') {
    if (!isTestDatabase(await databaseName())) throw new Error('Test sign-in is only allowed on a test database.');
    const v = (await cookies()).get(TEST_USER_COOKIE)?.value;
    return v && TEST_USER.test(v) ? { userId: v } : null;
  }
  return null;
}

/** The verified email addresses of whoever is signed in. */
export async function verifiedEmails(): Promise<string[]> {
  const mode = authMode();
  if (mode === 'clerk') return emailsOf(await currentUser());
  if (mode === 'test') {
    const v = (await cookies()).get(TEST_EMAIL_COOKIE)?.value?.trim().toLowerCase();
    return v ? [v] : [];
  }
  return [];
}
