import { Forbidden, NotSignedIn } from './errors';

/** The answer for a refused request: 401 when nobody is signed in, 403 for everyone else who may not. Null if `e` isn't a refusal. */
export function refusalResponse(e: unknown): Response | null {
  if (e instanceof NotSignedIn) return Response.json({ message: e.message }, { status: 401, headers: { 'Cache-Control': 'no-store' } });
  if (e instanceof Forbidden) return Response.json({ message: e.message }, { status: 403, headers: { 'Cache-Control': 'no-store' } });
  return null;
}
