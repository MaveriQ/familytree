import Link from 'next/link';
import ClerkAccountButton from './ClerkAccountButton';
import { authMode } from '@/server/auth/mode';

/** Who is signed in, and a way to sign out. Shown only in the bar of a member's pages. */
export default function AccountButton() {
  const mode = authMode();
  if (mode === 'clerk') return <ClerkAccountButton />;
  if (mode === 'test') return <Link href="/settings">Settings</Link>;
  return null;
}
