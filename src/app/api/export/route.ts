import { exportFor } from '@/server/dal/export';
import { asMember } from '@/server/dal/session';
import { refusalResponse } from '@/server/http';

export async function GET(request: Request): Promise<Response> {
  const q = new URL(request.url).searchParams;
  const version = q.get('version');
  if (version !== '5.5.1' && version !== '7.0') return Response.json({ message: 'Choose version 5.5.1 or 7.0.' }, { status: 400 });
  // Only an explicit request for everything asks for everything; the check decides whether this member may have it.
  const living = (q.get('living') ?? '').toLowerCase() === 'include' ? 'include' : 'leave-out';
  try {
    const reportOnly = q.get('report') === '1';
    const out = await asMember((d, member) => exportFor(d, member, version, living, reportOnly));
    if (reportOnly) return Response.json({ notes: out.notes }, { headers: { 'Cache-Control': 'no-store' } });
    return new Response(out.text, {
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Disposition': `attachment; filename="${out.fileName}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (e) {
    const refusal = refusalResponse(e);
    if (refusal) return refusal;
    throw e;
  }
}
