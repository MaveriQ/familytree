import { ImportError, MAX_UPLOAD_BYTES, uploadImport } from '@/server/dal/imports';
import { asMember } from '@/server/dal/session';
import { Forbidden } from '@/server/dal/tree';

export async function POST(request: Request): Promise<Response> {
  let file: FormDataEntryValue | null;
  try { file = (await request.formData()).get('file'); } catch { return Response.json({ message: 'Choose a family file first.' }, { status: 400 }); }
  if (!(file instanceof File)) return Response.json({ message: 'Choose a family file first.' }, { status: 400 });
  if (file.size > MAX_UPLOAD_BYTES) return Response.json({ message: 'This file is too big (the limit is 50 MB).' }, { status: 413 });
  try {
    const id = await asMember(async (d, member) => uploadImport(d, member, file.name, new Uint8Array(await file.arrayBuffer())));
    return Response.json({ id }, { status: 201 });
  } catch (e) {
    if (e instanceof Forbidden) return Response.json({ message: e.message }, { status: 403 });
    if (e instanceof ImportError) return Response.json({ message: e.message, line: e.line }, { status: 400 });
    throw e;
  }
}
