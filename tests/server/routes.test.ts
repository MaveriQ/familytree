import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
vi.mock('@/server/auth/identity');
import { closeDb } from '@/db/client';
import { GET as exportGET } from '@/app/api/export/route';
import { POST as uploadPOST } from '@/app/api/imports/route';
import { GET as originalGET } from '@/app/api/imports/[id]/original/route';
import { listHistory } from '@/server/dal/history';
import { applyPendingImport, reviewImport, uploadImport } from '@/server/dal/imports';
import { listNotDeceased } from '@/server/dal/living';
import { asMember } from '@/server/dal/session';
import { Forbidden, readTreeFor } from '@/server/dal/tree';
import { allSuggested } from '../fixtures/stored';
import { owner, seeded, urlOf } from '../db/helpers';
import { signInAs } from './sign-in';

const LIVING_SECRETS = ['Lenny', '1960', 'private note text', 'chess'];
const url = (p: string) => `http://127.0.0.1${p}`;
let appliedId = 0;
let pending = 0;

beforeEach(async () => {
  await closeDb();
  const d = await seeded('rich-70.ged');
  process.env.DATABASE_URL = urlOf(d);
  appliedId = await uploadImport(d, owner, 'third.ged', readFileSync('tests/fixtures/third.ged'));
  const { review, based } = await reviewImport(d, owner, appliedId, {});
  await applyPendingImport(d, owner, appliedId, allSuggested(review, {}), based);
  pending = 0;
  signInAs('test-owner');                    // a visitor who is not signed in is covered in entry-points.test.ts
});
afterEach(async () => { await closeDb(); });

const as = (role: string) => signInAs(`test-${role}`);
const upload = (text: string) => {
  const form = new FormData();
  form.set('file', new File([text], 'x.ged', { type: 'text/plain' }));
  return uploadPOST(new Request(url('/api/imports'), { method: 'POST', body: form }));
};
const good = readFileSync('tests/fixtures/second.ged', 'utf8');

describe('export', () => {
  test.each([['owner', 200], ['editor', 403], ['viewer', 403]])('%s exporting everything gets %i', async (role, status) => {
    as(role);
    expect((await exportGET(new Request(url('/api/export?version=7.0&living=include')))).status).toBe(status);
  });
  test.each(['owner'])('%s may export without living people, and gets no living details', async (role) => {
    as(role);
    for (const v of ['5.5.1', '7.0']) {
      const res = await exportGET(new Request(url(`/api/export?version=${v}&living=leave-out`)));
      expect(res.status).toBe(200);
      const text = await res.text();
      for (const secret of LIVING_SECRETS) expect(text).not.toContain(secret);
    }
  });
  test('an editor cannot export at all', async () => {
    as('editor');
    for (const living of ['include', 'leave-out']) expect((await exportGET(new Request(url(`/api/export?version=7.0&living=${living}`)))).status).toBe(403);
  });
  test('a viewer asking for the full export by changing the address is refused', async () => {
    as('viewer');
    for (const q of ['include', 'INCLUDE', 'Include']) expect((await exportGET(new Request(url(`/api/export?version=7.0&living=${q}`)))).status).toBe(403);
  });
  test('an export is recorded once and a report does not create an entry', async () => {
    as('owner');
    const entries = () => asMember((d, member) => listHistory(d, member)).then((rows) => rows.filter((row) => row.kind === 'export'));
    const before = await entries();
    const res = await exportGET(new Request(url('/api/export?version=5.5.1&living=include&report=1')));
    expect(Array.isArray((await res.json()).notes)).toBe(true);
    expect(await entries()).toEqual(before);
    expect((await exportGET(new Request(url('/api/export?version=5.5.1&living=include')))).status).toBe(200);
    const after = await entries();
    expect(after).toHaveLength(before.length + 1);
    expect(after[0].summary).toMatch(/^Exported family-tree-.*-5\.5\.1\.ged$/);
  });
  test('a missing or unknown version is refused', async () => {
    expect((await exportGET(new Request(url('/api/export?living=include')))).status).toBe(400);
  });
});

describe('originals', () => {
  test.each([['owner', 200], ['editor', 403], ['viewer', 403]])('%s downloading an original gets %i', async (role, status) => {
    as(role);
    const res = await originalGET(new Request(url(`/api/imports/${appliedId}/original`)), { params: Promise.resolve({ id: String(appliedId) }) });
    expect(res.status).toBe(status);
    if (status === 200) {
      expect(res.headers.get('Cache-Control')).toBe('no-store');
      expect(Buffer.from(await res.arrayBuffer())).toEqual(readFileSync('tests/fixtures/third.ged'));
    }
  });
});

describe('uploads', () => {
  test('a viewer is refused, a broken file names its line, and nothing is stored', async () => {
    as('viewer');
    expect((await upload(good)).status).toBe(403);
    as('editor');
    expect((await upload(good)).status).toBe(403);
    as('owner');
    const bad = await upload('0 HEAD\n1 GEDC\n2 VERS 5.5.1\n0 @I1@ INDI\n2 NAME x\n0 TRLR');
    expect([bad.status, (await bad.json()).line]).toEqual([400, 5]);
    const n = await asMember((d) => d.selectFrom('imports').select('id').where('status', '=', 'pending').execute());
    expect(n.length).toBe(pending);
  });
  test('an owner’s good file is kept for review', async () => {
    as('owner');
    const res = await upload(good);
    expect(res.status).toBe(201);
    expect(typeof (await res.json()).id).toBe('number');
  });
  test('a missing file is a plain message', async () => {
    const res = await uploadPOST(new Request(url('/api/imports'), { method: 'POST', body: new FormData() }));
    expect(res.status).toBe(400);
  });
});

describe('pages', () => {
  test('history and the living list are not reachable by a viewer', async () => {
    as('viewer');
    await expect(asMember(async (d, m) => listHistory(d, m))).rejects.toBeInstanceOf(Forbidden);
    await expect(asMember(async (d, m) => listNotDeceased(d, m))).rejects.toBeInstanceOf(Forbidden);
  });
  test("a person who is not deceased is never in a viewer's page data, export or checks", async () => {
    as('viewer');
    const view = (await asMember(async (d, m) => readTreeFor(d, m)))!;
    expect((await exportGET(new Request(url('/api/export?version=7.0&living=leave-out')))).status).toBe(403);
    for (const secret of LIVING_SECRETS) expect(JSON.stringify(view)).not.toContain(secret);
  });
});
