import { clerkMiddleware } from '@clerk/nextjs/server';
import { NextResponse, type NextFetchEvent, type NextRequest } from 'next/server';
import { authMode } from '@/server/auth/mode';

const clerk = clerkMiddleware(() => undefined, () => ({
  authorizedParties: process.env.FAMILY_DEPLOYMENT === 'production' ? [process.env.FAMILY_APP_URL!] : undefined,
}));

/**
 * Only makes Clerk's session available to `auth()`. It decides nothing about who may see what: that is
 * `currentMember()` and `accessFor`, on every request. A bad sign-in configuration throws here, so every request fails.
 */
export default function proxy(request: NextRequest, event: NextFetchEvent) {
  if (authMode() === 'clerk') return clerk(request, event);
  return NextResponse.next();
}

export const config = {
  matcher: [
    '/((?!_next|[^?]*\\.(?:html?|css|js(?!on)|jpe?g|webp|png|gif|svg|ttf|woff2?|ico|csv|docx?|xlsx?|zip|webmanifest)).*)',
    '/(api|trpc)(.*)',
  ],
};
