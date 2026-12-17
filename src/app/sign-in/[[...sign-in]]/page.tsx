import { SignIn } from '@clerk/nextjs';
import { connection } from 'next/server';
import { authMode } from '@/server/auth/mode';

export default async function Page() {
  await connection();   // decided per request, never at build time
  if (authMode() === 'clerk') return <main className="message"><SignIn /></main>;
  return (
    <main className="message">
      <h1>Sign-in is not set up</h1>
      <p>Add the sign-in keys to .env.local, as the README explains.</p>
    </main>
  );
}
