import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { sql } from 'kysely';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
vi.mock('@/server/auth/identity');
vi.mock('next/navigation', () => ({ redirect: vi.fn(() => { throw new Error('redirected'); }) }));
import { closeDb, db } from '@/db/client';
import { seeded, urlOf } from '../db/helpers';
import { signInAs } from './sign-in';

const u = (p: string) => `http://127.0.0.1${p}`;
const form = () => { const f = new FormData(); f.set('file', new File(['0 HEAD\n0 TRLR\n'], 'x.ged')); return f; };
type Call = () => Promise<unknown>;
/** Every exported function in every route and server action. A new one that isn't added here fails the first test. */
export const ENTRY_POINTS: Record<string, Record<string, Call>> = {
  'api/export/route.ts': { GET: async () => (await import('@/app/api/export/route')).GET(new Request(u('/api/export?version=7.0&living=include'))) },
  'api/imports/route.ts': { POST: async () => (await import('@/app/api/imports/route')).POST(new Request(u('/api/imports'), { method: 'POST', body: form() })) },
  'api/imports/[id]/original/route.ts': { GET: async () => (await import('@/app/api/imports/[id]/original/route')).GET(new Request(u('/api/imports/1/original')), { params: Promise.resolve({ id: '1' }) }) },
  'history/actions.ts': { reviewProposal: async () => (await import('@/app/history/actions')).reviewProposal(1, true, '', true) },
  'import/actions.ts': {
    reviewWith: async () => (await import('@/app/import/actions')).reviewWith(1, {}),
    confirmImport: async () => (await import('@/app/import/actions')).confirmImport(1, {} as never, 0),
    discardImport: async () => (await import('@/app/import/actions')).discardImport(1),
  },
  'editor/actions.ts': {
    searchPeople: async () => (await import('@/app/editor/actions')).searchPeople('Example'),
    personDetails: async () => (await import('@/app/editor/actions')).personDetails('I1'),
    saveDetail: async () => (await import('@/app/editor/actions')).saveDetail('I1', undefined, '', { tag: 'NAME', index: 0, value: 'Example' }),
    savePersonStatus: async () => (await import('@/app/editor/actions')).savePersonStatus('I1', '', 'living', false),
    saveParentLink: async () => (await import('@/app/editor/actions')).saveParentLink('F1', 'I1', 'adopted', 1),
    saveFactOperation: async () => (await import('@/app/editor/actions')).saveFactOperation('I1', undefined, 0, '', { kind: 'prefer' }),
    saveStartingPerson: async () => (await import('@/app/editor/actions')).saveStartingPerson('I1'),
    previewRemoval: async () => (await import('@/app/editor/actions')).previewRemoval({ person: 'I1' }),
    applyRemoval: async () => (await import('@/app/editor/actions')).applyRemoval({ person: 'I1' }, 1),
    previewFamilyMerge: async () => (await import('@/app/editor/actions')).previewFamilyMerge('F1', 'F2'),
    applyFamilyMerge: async () => (await import('@/app/editor/actions')).applyFamilyMerge('F1', 'F2', 1),
    previewMerge: async () => (await import('@/app/editor/actions')).previewMerge('I1', 'I2'),
    applyMerge: async () => (await import('@/app/editor/actions')).applyMerge('I1', 'I2', 1),
    previewUndo: async () => (await import('@/app/editor/actions')).previewUndo(1),
    confirmUndo: async () => (await import('@/app/editor/actions')).confirmUndo(1, 1, []),
    saveRelative: async () => (await import('@/app/editor/actions')).saveRelative({ anchor: 'I1', relation: 'sibling', name: 'Example' }, 1),
  },
  'accept/actions.ts': { acceptMyInvitation: async () => (await import('@/app/accept/actions')).acceptMyInvitation('x', 0) },
  'members/actions.ts': {
    invite: async () => (await import('@/app/members/actions')).invite('Pat Example', 'pat@example.com', 'editor'),
    sendAgain: async () => (await import('@/app/members/actions')).sendAgain('local-editor'),
    cancelInvite: async () => (await import('@/app/members/actions')).cancelInvite('local-editor'),
    setRole: async () => (await import('@/app/members/actions')).setRole('local-editor', 'viewer'),
    remove: async () => (await import('@/app/members/actions')).remove('local-editor'),
  },
  'settings/actions.ts': { saveHomePerson: async () => (await import('@/app/settings/actions')).saveHomePerson('I1'), saveTourSeen: async () => (await import('@/app/settings/actions')).saveTourSeen(true) },
  'living/actions.ts': { markSelectedDeceased: async () => (await import('@/app/living/actions')).markSelectedDeceased(['I1'], 0) },
};
const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => { const p = path.join(dir, f); return statSync(p).isDirectory() ? files(p) : [p]; });

/** Every route file, and every file marked 'use server', whatever it is called or however it exports. Compared with what the modules really export. */
test('every route and server action is in this list, with every function it exports', async () => {
  const found: Record<string, string[]> = {};
  for (const f of files('src').filter((f) => /\/route\.tsx?$/.test(f) || /^\s*['"]use server['"]/m.test(readFileSync(f, 'utf8')))) {
    const mod = await import(/* @vite-ignore */ path.resolve(f));
    const fns = Object.entries(mod).filter(([, v]) => typeof v === 'function').map(([k]) => k).sort();
    found[path.relative('src/app', f)] = fns;
  }
  expect(found).toEqual(Object.fromEntries(Object.entries(ENTRY_POINTS).map(([k, v]) => [k, Object.keys(v).sort()])));
});

const snapshot = async () => (await sql<{ s: string }>`select (select count(*) from actions) || '/' || (select count(*) from imports) || '/' ||
  (select string_agg(id || role || status, ',' order by id) from members) || '/' || (select count(*) from people where placeholder) as s`.execute(db())).rows[0].s;
/** The call was refused with this message (or this status), and the answer has no family data in it. */
const refused = async (call: Call, status: number, message: string) => {
  const r = await call().catch((e) => e);
  if (r instanceof Response) { expect(r.status).toBe(status); expect(await r.text()).not.toMatch(/Aziz|HEAD|INDI/); return; }
  if (r instanceof Error) { expect(r.message).toBe(message); return; }
  expect(JSON.stringify(r)).toContain(message);
};
beforeEach(async () => { await closeDb(); process.env.DATABASE_URL = urlOf(await seeded('sample.ged')); });
afterEach(async () => { await closeDb(); });

for (const [file, fns] of Object.entries(ENTRY_POINTS)) for (const [name, call] of Object.entries(fns)) {
  test(`${file} ${name}: signed out is refused and changes nothing`, async () => {
    signInAs(null);
    const before = await snapshot();
    await refused(call, 401, 'Please sign in first.');
    expect(await snapshot()).toBe(before);
  });
  if (name !== 'acceptMyInvitation') test(`${file} ${name}: a stranger is refused and changes nothing`, async () => {
    signInAs('test-stranger', ['stranger@example.com']);
    const before = await snapshot();
    await refused(call, 403, "You don't have access to this family tree.");
    expect(await snapshot()).toBe(before);
  });
}
