import { createHash } from 'node:crypto';
import type { Kysely } from 'kysely';
import type { Database } from '@/db/schema';
import { CharsetError, decodeGedcom } from '@/gedcom/charset';
import type { StoredTree } from '@/gedcom/node';
import { GedcomError, parseGedcom } from '@/gedcom/parse';
import { toStored } from '@/gedcom/store';
import type { Problem } from '@/gedcom/node';
import { applyImport, buildReview, idAllocator, type Decisions, type Review } from '@/import/review';
import type { Member } from '../access';
import { latestActionId, readSnapshot, recordAction, StaleError, withAction, withMemberLock } from './action';
import { assertCan, Forbidden, loadStored, saveStored } from './tree';

export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

/** The file could not be read as a family file. `line` says where, when it is a line. */
export class ImportError extends Error {
  constructor(message: string, public line?: number) { super(message); this.name = 'ImportError'; }
}
class AlreadyApplied extends Error {}

function readFile(bytes: Uint8Array): { stored: StoredTree; problems: Problem[]; version: '5.5.1' | '7.0' } {
  if (bytes.length > MAX_UPLOAD_BYTES) throw new ImportError('This file is too big (the limit is 50 MB).');
  try {
    const file = parseGedcom(decodeGedcom(bytes));
    const { stored, problems } = toStored(file);
    return { stored, problems, version: file.version.startsWith('7') ? '7.0' : '5.5.1' };
  } catch (e) {
    if (e instanceof GedcomError) throw new ImportError(e.message, e.line);
    if (e instanceof CharsetError) throw new ImportError(e.message);
    throw e;
  }
}

/** Keeps the file as it came, and checks it can be read. Nothing is stored for a file that can't. */
export async function uploadImport(d: Kysely<Database>, member: Member, fileName: string, bytes: Uint8Array, pause?: () => Promise<void>): Promise<number> {
  assertCan(member, 'import');
  const { version } = readFile(bytes);              // parsing stays outside the lock
  await pause?.();                                  // tests only: a moment between "may import" and "saved"
  return withMemberLock(d, member, async (tx) => {  // the member is checked again, under the lock, right before the write
    const row = await tx.insertInto('imports').values({
      member_id: member.id, file_name: fileName, bytes: Buffer.from(bytes), sha256: createHash('sha256').update(bytes).digest('hex'),
      version, status: 'pending', based_on: await latestActionId(tx), action_id: null,
    }).returning('id').executeTakeFirstOrThrow();
    return row.id;
  });
}

async function pending(d: Kysely<Database>, id: number) {
  const row = await d.selectFrom('imports').selectAll().where('id', '=', id).executeTakeFirst();
  if (!row) throw new ImportError('That import is no longer there.');
  return row;
}

export async function reviewImport(d: Kysely<Database>, member: Member, id: number, matches: Record<string, string> = {}):
  Promise<{ review: Review; based: number; fileName: string }> {
  assertCan(member, 'import');
  const row = await pending(d, id);
  if (row.member_id !== member.id) throw new Forbidden();
  if (row.status !== 'pending') throw new ImportError('This file was already imported.');
  const { stored: incoming, problems } = readFile(row.bytes);
  const { existing, based } = await readSnapshot(d, async (tx) => ({ existing: await loadStored(tx), based: await latestActionId(tx) }));
  return { review: buildReview(existing, incoming, problems, matches), based, fileName: row.file_name };
}

export type ApplyResult = { actionId: number; newPeople: number; details: number } | { unchanged: true } | { stale: true } | { alreadyApplied: true };

export async function applyPendingImport(d: Kysely<Database>, member: Member, id: number, decisions: Decisions, based: number): Promise<ApplyResult> {
  assertCan(member, 'import');
  const row = await pending(d, id);
  if (row.status !== 'pending') return { alreadyApplied: true };
  const { stored: incoming } = readFile(row.bytes);
  try {
    return await withAction(d, member, { kind: 'import', summary: `Imported ${row.file_name}`, importId: id, keepEmpty: true }, async (tx, actionId) => {
      const existing = await loadStored(tx);
      const historical = await tx.selectFrom('changes').select('row_key').distinct()
        .where('table_name', 'in', ['people', 'families', 'records']).execute();
      const reserved = historical.flatMap(({ row_key }) => typeof row_key.id === 'string' ? [row_key.id] : []);
      const after = applyImport(existing, incoming, decisions, idAllocator(existing, incoming, reserved));
      await saveStored(tx, existing, after);
      const n = after.people.length - existing.people.length;
      const m = Object.values(decisions.details).filter((c) => c !== 'skip').length;
      const changed = await tx.selectFrom('changes').select('id').where('action_id', '=', actionId).limit(1).executeTakeFirst();
      if (!changed) {
        await tx.updateTable('actions').set({ kind: 'import-no-change', summary: `Imported ${row.file_name}: no tree changes` })
          .where('id', '=', actionId).execute();
        await tx.updateTable('imports').set({ status: 'applied', action_id: actionId }).where('id', '=', id).execute();
        return { unchanged: true } as const;
      }
      await tx.updateTable('actions').set({ summary: `Imported ${row.file_name}: ${n} new ${n === 1 ? 'person' : 'people'}, ${m} ${m === 1 ? 'detail' : 'details'}` }).where('id', '=', actionId).execute();
      await tx.updateTable('imports').set({ status: 'applied', action_id: actionId }).where('id', '=', id).execute();
      return { actionId, newPeople: n, details: m };
    }, {
      basedOn: based,
      check: async (tx) => {
        const r = await tx.selectFrom('imports').select(['status', 'member_id']).where('id', '=', id).forUpdate().executeTakeFirst();   // locked, so cancelling cannot slip in after the check
        if (!r || r.status !== 'pending' || r.member_id !== member.id) throw new AlreadyApplied();
      },
    });
  } catch (e) {
    if (e instanceof StaleError) return { stale: true };
    if (e instanceof AlreadyApplied) return { alreadyApplied: true };
    throw e;
  }
}

export async function cancelImport(d: Kysely<Database>, member: Member, id: number, pause?: () => Promise<void>): Promise<void> {
  assertCan(member, 'import');
  await pause?.();                                  // tests only
  await withMemberLock(d, member, (tx) =>
    tx.deleteFrom('imports').where('id', '=', id).where('status', '=', 'pending').where('member_id', '=', member.id).execute());
}

/** The file exactly as uploaded. Owners only, and only once it has been applied. */
export async function originalFile(d: Kysely<Database>, member: Member, id: number): Promise<{ fileName: string; bytes: Uint8Array }> {
  assertCan(member, 'originals');
  return withMemberLock(d, member, async (tx) => {
    const row = await pending(tx, id);
    if (row.status !== 'applied') throw new ImportError('This file has not been imported.');
    await recordAction(tx, member.id, {
      kind: 'export', summary: `Exported original import ${row.file_name}`, importId: id, keepEmpty: true,
    }, async () => {});
    return { fileName: row.file_name, bytes: new Uint8Array(row.bytes) };
  });
}

/** For `npm run db:import` and the browser tests: a whole file into a tree with nothing in it, in one action, keeping the file's ids. */
export async function importIntoEmptyTree(d: Kysely<Database>, member: Member, fileName: string, bytes: Uint8Array, married: boolean):
  Promise<{ people: number; families: number }> {
  const now = await readSnapshot(d, (tx) => loadStored(tx));
  if (now.people.length + now.families.length + now.records.length > 0) {
    throw new ImportError('The tree already has people in it. This only imports into an empty tree. Use the Import page to add a file to a tree.');
  }
  const id = await uploadImport(d, member, fileName, bytes);
  const { review, based } = await reviewImport(d, member, id, {});
  const res = await applyPendingImport(d, member, id, { matches: {}, details: {}, markMarried: married ? review.unmarried.map((u) => u.key) : [] }, based);
  if (!('actionId' in res)) throw new ImportError('Nothing was imported.');
  const after = await readSnapshot(d, (tx) => loadStored(tx));
  return { people: after.people.length, families: after.families.length };
}
