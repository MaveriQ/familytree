import { describe, expect, test } from 'vitest';
import { authMode, isTestDatabase } from '@/server/auth/mode';
import { Forbidden, NotAMember, NotSignedIn } from '@/server/errors';
import { Forbidden as FromTree } from '@/server/dal/tree';

const PK = 'pk_test_placeholder', SK = 'sk_test_placeholder';
describe('authMode', () => {
  test('no keys and no test switch: sign-in is off', () => expect(authMode({})).toBe('off'));
  test('both Clerk keys: clerk', () => expect(authMode({ NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: PK, CLERK_SECRET_KEY: SK })).toBe('clerk'));
  test('test switch alone: test', () => expect(authMode({ FAMILY_TEST_SIGN_IN: '1' })).toBe('test'));
  test('empty keys count as unset', () => expect(authMode({ FAMILY_TEST_SIGN_IN: '1', CLERK_SECRET_KEY: '', NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: '' })).toBe('test'));
  test('only exactly "1" switches the test sign-in on', () => {
    for (const v of ['true', 'yes', '0', ' 1']) expect(authMode({ FAMILY_TEST_SIGN_IN: v })).toBe('off');
  });
  test('the test switch next to any Clerk key stops the app', () => {
    expect(() => authMode({ FAMILY_TEST_SIGN_IN: '1', CLERK_SECRET_KEY: SK })).toThrow(/alongside Clerk keys/);
    expect(() => authMode({ FAMILY_TEST_SIGN_IN: '1', NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: PK })).toThrow(/alongside Clerk keys/);
  });
  test('one Clerk key without the other stops the app', () => {
    expect(() => authMode({ CLERK_SECRET_KEY: SK })).toThrow(/both Clerk keys/);
    expect(() => authMode({ NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: PK })).toThrow(/both Clerk keys/);
  });
  test('FAMILY_ACT_AS is refused, whatever else is set', () => {
    expect(() => authMode({ FAMILY_ACT_AS: 'owner' })).toThrow(/FAMILY_ACT_AS has been removed/);
    expect(() => authMode({ FAMILY_ACT_AS: 'viewer', NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: PK, CLERK_SECRET_KEY: SK })).toThrow(/FAMILY_ACT_AS has been removed/);
  });
});
test('test databases are the browser-test one and the throwaway t_ ones only', () => {
  for (const n of ['familytree_e2e', 't_0123456789ab']) expect(isTestDatabase(n)).toBe(true);
  for (const n of ['familytree', 'familytree_e2e_x', 'x_familytree_e2e', 't_0123', 'T_0123456789ab', 't_0123456789abc', 'postgres']) expect(isTestDatabase(n)).toBe(false);
});
test('refusals are all Forbidden, with their own words', () => {
  expect(new NotSignedIn()).toBeInstanceOf(Forbidden);
  expect(new NotAMember()).toBeInstanceOf(Forbidden);
  expect(new NotSignedIn().message).toBe('Please sign in first.');
  expect(new NotAMember().message).toBe("You don't have access to this family tree.");
  expect(new Forbidden().message).toBe("You don't have permission to do that.");
  expect(FromTree).toBe(Forbidden);
});
test('the test runner never sees real Clerk keys, whatever .env.local holds', () => {
  expect(!process.env.CLERK_SECRET_KEY).toBe(true);   // a boolean, so a failure can never print the key
  expect(!process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY).toBe(true);
  expect(authMode(process.env)).toBe('off');
});

test('the deployed release requires live Clerk keys and a canonical HTTPS origin', () => {
  const production = {
    FAMILY_DEPLOYMENT: 'production',
    NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: 'pk_live_placeholder',
    CLERK_SECRET_KEY: 'sk_live_placeholder',
    FAMILY_APP_URL: 'https://tree.example.com',
  };
  expect(authMode(production)).toBe('clerk');
  expect(() => authMode({ ...production, FAMILY_TEST_SIGN_IN: '1' })).toThrow(/disabled in production/);
  expect(() => authMode({ ...production, NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY: PK })).toThrow(/live Clerk keys/);
  expect(() => authMode({ ...production, CLERK_SECRET_KEY: SK })).toThrow(/live Clerk keys/);
  for (const url of ['', 'http://tree.example.com', 'https://tree.example.com/', 'https://tree.example.com/sign-up']) {
    expect(() => authMode({ ...production, FAMILY_APP_URL: url })).toThrow(/public HTTPS origin/);
  }
});
