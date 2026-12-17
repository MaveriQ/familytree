import type { BrowserContext } from '@playwright/test';

import { E2E_ORIGIN as ORIGIN } from './origin';
const MEMBERS = { owner: 'test-owner', editor: 'test-editor', viewer: 'test-viewer' } as const;

/**
 * Signs in as a test user by setting the cookies the server accepts only in test mode (see src/server/auth/identity.ts).
 * A member of the test database needs only the id. Someone else gives their user id and the email address they signed in with.
 */
export async function signIn(context: BrowserContext, who: keyof typeof MEMBERS | { userId: string; email?: string }): Promise<void> {
  const user = typeof who === 'string' ? MEMBERS[who] : who.userId;
  const email = typeof who === 'string' ? undefined : who.email;
  const cookies = [{ name: 'familytree_test_user', value: user, url: ORIGIN }];
  if (email) cookies.push({ name: 'familytree_test_email', value: email, url: ORIGIN });
  await context.clearCookies();
  await context.addCookies(cookies);
}
