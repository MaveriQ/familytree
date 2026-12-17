import { SignIn } from '@clerk/nextjs';
import { connection } from 'next/server';
import { authMode } from '@/server/auth/mode';
import Gate from '@/ui/Gate';

export default async function Page() {
  await connection();   // decided per request, never at build time
  const mode = authMode();
  if (mode === 'clerk') return <main className="message"><SignIn /></main>;
  return <Gate kind={mode === 'off' ? 'not-set-up' : 'signed-out'} />;
}
