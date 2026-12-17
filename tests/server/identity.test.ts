import { afterEach, beforeEach, expect, test, vi } from 'vitest';
vi.mock('@clerk/nextjs/server', () => ({ auth: vi.fn(), currentUser: vi.fn(), clerkClient: vi.fn(), clerkMiddleware: vi.fn() }));
vi.mock('next/headers', () => ({ cookies: vi.fn() }));
import { auth, currentUser } from '@clerk/nextjs/server';
import { cookies } from 'next/headers';
import { currentIdentity, emailsOf, verifiedEmails } from '@/server/auth/identity';

const env = { ...process.env };
afterEach(() => { process.env = { ...env }; vi.resetAllMocks(); });
const clerkMode = () => Object.assign(process.env, { NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: 'pk_test_placeholder', CLERK_SECRET_KEY: 'sk_test_placeholder', FAMILY_TEST_SIGN_IN: '' });
const testMode = () => Object.assign(process.env, { NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: '', CLERK_SECRET_KEY: '', FAMILY_TEST_SIGN_IN: '1' });
const jar = (c: Record<string, string>) => vi.mocked(cookies).mockResolvedValue({ get: (n: string) => (n in c ? { name: n, value: c[n] } : undefined) } as never);
const db = (name: string) => async () => name;
beforeEach(() => { delete process.env.FAMILY_ACT_AS; });

test('clerk: a signed-in session gives its user id; a signed-out one gives nobody', async () => {
  clerkMode();
  vi.mocked(auth).mockResolvedValueOnce({ isAuthenticated: true, userId: 'user_abc' } as never);
  expect(await currentIdentity(db('familytree'))).toEqual({ userId: 'user_abc' });
  vi.mocked(auth).mockResolvedValueOnce({ isAuthenticated: false, userId: null } as never);
  expect(await currentIdentity(db('familytree'))).toBeNull();
});
test('clerk: the test cookie is ignored', async () => {
  clerkMode();
  jar({ familytree_test_user: 'test-owner' });
  vi.mocked(auth).mockResolvedValue({ isAuthenticated: false, userId: null } as never);
  expect(await currentIdentity(db('familytree_e2e'))).toBeNull();
});
test('only verified addresses count, lower-cased and trimmed', () => {
  expect(emailsOf({ emailAddresses: [
    { emailAddress: ' Sam@Example.com ', verification: { status: 'verified' } },
    { emailAddress: 'other@example.com', verification: { status: 'unverified' } },
    { emailAddress: 'none@example.com', verification: null },
    { emailAddress: 'sam@example.com', verification: { status: 'verified' } },
  ] })).toEqual(['sam@example.com']);
  expect(emailsOf(null)).toEqual([]);
});
test('clerk: verifiedEmails reads the current user', async () => {
  clerkMode();
  vi.mocked(currentUser).mockResolvedValue({ emailAddresses: [{ emailAddress: 'pat@example.com', verification: { status: 'verified' } }] } as never);
  expect(await verifiedEmails()).toEqual(['pat@example.com']);
});
test('test mode: refused on any database but a test one', async () => {
  testMode();
  jar({ familytree_test_user: 'test-owner' });
  await expect(currentIdentity(db('familytree'))).rejects.toThrow(/only allowed on a test database/);
  expect(await currentIdentity(db('familytree_e2e'))).toEqual({ userId: 'test-owner' });
  expect(await currentIdentity(db('t_0123456789ab'))).toEqual({ userId: 'test-owner' });
});
test('test mode: only test- ids are accepted', async () => {
  testMode();
  for (const v of ['user_2abc', 'local-owner', 'test-', 'test-OWNER', `test-${'a'.repeat(41)}`]) {
    jar({ familytree_test_user: v });
    expect(await currentIdentity(db('familytree_e2e'))).toBeNull();
  }
});
test('test mode: the address comes from its own cookie', async () => {
  testMode();
  jar({ familytree_test_user: 'test-sam', familytree_test_email: ' Sam@Example.com ' });
  expect(await verifiedEmails()).toEqual(['sam@example.com']);
});
test('off: nobody, and the test cookie is ignored', async () => {
  Object.assign(process.env, { NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: '', CLERK_SECRET_KEY: '', FAMILY_TEST_SIGN_IN: '' });
  jar({ familytree_test_user: 'test-owner' });
  expect(await currentIdentity(db('familytree_e2e'))).toBeNull();
  expect(await verifiedEmails()).toEqual([]);
});
