import { UserButton } from '@clerk/nextjs';
import { authMode } from '@/server/auth/mode';

/** Who is signed in, and a way to sign out. Shown only in the bar of a member's pages. */
export default function AccountButton() {
  const mode = authMode();
  if (mode === 'clerk') return <UserButton />;
  if (mode === 'test') return <span>Signed in for testing</span>;
  return null;
}
