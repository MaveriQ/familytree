import Link from 'next/link';
import { authMode } from '@/server/auth/mode';
import type { Waiting } from '@/server/dal/members';
import JoinPanel from './JoinButton';
import SwitchAccount from './SwitchAccount';

export type GateKind = 'signed-out' | 'not-set-up' | 'no-access' | 'invited';

/** What a visitor sees instead of the tree: no navigation, no names, nothing from the family. */
export default function Gate({ kind, invitation }: { kind: GateKind; invitation?: Waiting | null }) {
  if (kind === 'invited' && invitation) {
    return <main className="message"><JoinPanel initial={invitation} /><p><SwitchAccount mode={authMode()} /></p></main>;
  }
  if (kind === 'not-set-up') {
    return (
      <main className="message">
        <h1>Sign-in is not set up</h1>
        <p>Add the sign-in keys to .env.local, as the README explains.</p>
      </main>
    );
  }
  if (kind === 'signed-out') {
    return (
      <main className="message">
        <h1>Sign in to see the family tree</h1>
        <p><Link href="/sign-in">Sign in</Link></p>
      </main>
    );
  }
  return (
    <main className="message">
      <h1>You don&apos;t have access to this family tree</h1>
      <p>Ask the owner to invite the email address you signed in with.</p>
      <p><SwitchAccount mode={authMode()} /></p>
    </main>
  );
}
