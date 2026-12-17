import { ImportError, originalFile } from '@/server/dal/imports';
import { asMember } from '@/server/dal/session';
import { Forbidden } from '@/server/dal/tree';

export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }): Promise<Response> {
  const { id } = await ctx.params;
  if (!/^\d+$/.test(id)) return Response.json({ message: 'Not found.' }, { status: 404 });
  try {
    const f = await asMember((d, member) => originalFile(d, member, Number(id)));
    return new Response(Buffer.from(f.bytes), {
      headers: {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(f.fileName)}`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (e) {
    if (e instanceof Forbidden) return Response.json({ message: e.message }, { status: 403 });
    if (e instanceof ImportError) return Response.json({ message: e.message }, { status: 404 });
    throw e;
  }
}
