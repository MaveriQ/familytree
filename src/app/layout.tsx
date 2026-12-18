import { ClerkProvider } from '@clerk/nextjs';
import { connection } from 'next/server';
import type { Metadata, Viewport } from 'next';
import { authMode } from '@/server/auth/mode';
import './globals.css';

export const metadata: Metadata = { title: 'Family tree' };
export const viewport: Viewport = { width: 'device-width', initialScale: 1 };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  await connection();
  const page = (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
  // Clerk's provider only when sign-in is really Clerk. A contradictory configuration throws here and fails every page.
  return authMode() === 'clerk' ? <ClerkProvider>{page}</ClerkProvider> : page;
}
