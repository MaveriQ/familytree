export type AuthMode = 'clerk' | 'test' | 'off';

const set = (v: string | undefined) => v !== undefined && v !== '';

/**
 * How sign-in works in this process. Decided from the environment on every call, and any contradictory
 * setting stops the app rather than choosing, so a bad configuration fails closed.
 */
export function authMode(env: Record<string, string | undefined> = process.env): AuthMode {
  if (set(env.FAMILY_ACT_AS)) throw new Error('FAMILY_ACT_AS has been removed. Sign in instead: see the README.');
  const pk = set(env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY), sk = set(env.CLERK_SECRET_KEY);
  const test = env.FAMILY_TEST_SIGN_IN === '1';
  if (env.FAMILY_DEPLOYMENT === 'production') {
    if (set(env.FAMILY_TEST_SIGN_IN)) throw new Error('Test sign-in is disabled in production.');
    if (!/^pk_live_.+$/.test(env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ?? '') || !/^sk_live_.+$/.test(env.CLERK_SECRET_KEY ?? '')) {
      throw new Error('Production requires live Clerk keys.');
    }
    const origin = env.FAMILY_APP_URL ?? '';
    const url = URL.canParse(origin) ? new URL(origin) : undefined;
    if (!url || url.protocol !== 'https:' || origin !== url.origin || url.port) {
      throw new Error('FAMILY_APP_URL must be the public HTTPS origin.');
    }
    return 'clerk';
  }
  if (test && (pk || sk)) throw new Error('Test sign-in cannot be switched on alongside Clerk keys.');
  if (test) return 'test';
  if (pk && sk) return 'clerk';
  if (pk || sk) throw new Error('Set both Clerk keys, or neither.');
  return 'off';
}

/** The browser-test database and the throwaway databases the tests make: nothing else may use the test sign-in. */
export function isTestDatabase(name: string): boolean {
  return name === 'familytree_e2e' || /^t_[0-9a-f]{12}$/.test(name);
}
