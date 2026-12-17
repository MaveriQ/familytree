'use client';

import { SignOutButton } from '@clerk/nextjs';
import { useRouter } from 'next/navigation';

const LABEL = 'Sign in with a different account';
const TEST_COOKIES = ['familytree_test_user', 'familytree_test_email'];

/**
 * For someone who is signed in as the wrong person: sign out, then sign in again. The mode is passed down from the
 * server, so nothing here decides who is allowed to see anything.
 */
export default function SwitchAccount({ mode }: { mode: 'clerk' | 'test' | 'off' }) {
  const router = useRouter();
  if (mode === 'clerk') return <SignOutButton redirectUrl="/sign-in"><button type="button" className="link">{LABEL}</button></SignOutButton>;
  if (mode === 'test') {
    const go = () => {
      for (const c of TEST_COOKIES) document.cookie = `${c}=; Max-Age=0; path=/`;   // test sign-in cookies are plain cookies
      router.push('/sign-in');
    };
    return <button type="button" className="link" onClick={go}>{LABEL}</button>;
  }
  return null;
}
