import { readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { sql } from 'kysely';
import { makeDb } from '../../src/db/client';
import { resetE2eDatabase } from './reset';
import { E2E_ORIGIN } from './origin';
import { signIn } from './sign-in';

const PAGES = ['/', '/import', '/import/1', '/export', '/living', '/history', '/members', '/settings'];
const PUBLIC = ['/sign-in', '/sign-up'];
const APIS = ['/api/export?version=7.0&living=include', '/api/export?version=7.0&living=leave-out', '/api/imports/1/original'];

/** What is really saved: read straight from the browser-test database, never from the page. */
const row = async (email: string) => {
  const d = makeDb(process.env.E2E_DATABASE_URL!);
  try { return (await sql<{ role: string; status: string; clerk_user_id: string | null }>`select role, status, clerk_user_id from members where email = ${email} order by invited_at desc limit 1`.execute(d)).rows[0]; }
  finally { await d.destroy(); }
};
test.beforeEach(async () => { await resetE2eDatabase(); });

test('every page in the app is in the list below', () => {
  const walk = (dir: string): string[] => readdirSync(dir).flatMap((f) => { const p = path.join(dir, f); return statSync(p).isDirectory() ? walk(p) : [p]; });
  const routes = walk('src/app').filter((f) => f.endsWith('page.tsx'))
    .map((f) => '/' + path.dirname(path.relative('src/app', f)).replace(/^\.$/, '').replace('[id]', '1').replace(/\/?\[\[\.\.\.[^\]]+\]\]/, ''));
  expect(routes.map((r) => r.replace(/\/$/, '') || '/').sort()).toEqual([...PAGES, ...PUBLIC].sort());
});
test('signed out: every page asks to sign in and shows no one; every download is refused', async ({ page, request }) => {
  for (const p of PAGES) {
    await page.goto(p);
    await expect(page.getByRole('heading', { name: 'Sign in to see the family tree' })).toBeVisible();
    expect(await page.content()).not.toContain('Aziz');
  }
  for (const a of APIS) expect((await request.get(a)).status()).toBe(401);
});
test('a stranger sees no one', async ({ page, context }) => {
  await signIn(context, { userId: 'test-stranger', email: 'stranger@example.com' });
  for (const p of PAGES) {
    await page.goto(p);
    await expect(page.getByRole('heading', { name: "You don't have access to this family tree" })).toBeVisible();
    expect(await page.content()).not.toContain('Aziz');
  }
  for (const a of APIS) expect((await context.request.get(a)).status()).toBe(403);
});
test('a viewer guessing addresses gets nothing private', async ({ page, context }) => {
  await signIn(context, 'viewer');
  for (const api of APIS) expect((await context.request.get(api)).status()).toBe(403);
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'Export' })).toHaveCount(0);
  expect((await page.goto('/members'))?.status()).toBe(404);
  await expect(page.getByRole('link', { name: 'Members' })).toHaveCount(0);
});
test('an editor cannot see Import, Export or Members', async ({ page, context }) => {
  await signIn(context, 'editor');
  await page.goto('/');
  await expect(page.getByRole('link', { name: 'History' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Export' })).toHaveCount(0);
  expect((await page.request.get('/api/export?version=7.0&living=leave-out')).status()).toBe(403);
  await expect(page.getByRole('link', { name: 'Import' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Members' })).toHaveCount(0);
  expect((await page.goto('/members'))?.status()).toBe(404);
});
test('invite, join, change role, remove: each change is saved and takes effect on the next request', async ({ browser }) => {
  const ownerCtx = await browser.newContext({ baseURL: E2E_ORIGIN }); await signIn(ownerCtx, 'owner');
  const o = await ownerCtx.newPage();
  await o.goto('/members');
  await o.getByLabel('Name').fill('Sam Example');
  await o.getByLabel('Email address').fill('Sam@Example.com');
  await o.getByLabel('Editor').check();
  await o.getByRole('button', { name: 'Send invitation' }).click();
  await expect(o.getByText('Invitation sent to sam@example.com.')).toBeVisible();
  expect(await row('sam@example.com')).toEqual({ role: 'editor', status: 'invited', clerk_user_id: null });

  const otherCtx = await browser.newContext({ baseURL: E2E_ORIGIN }); await signIn(otherCtx, { userId: 'test-pat', email: 'pat@example.com' });
  const other = await otherCtx.newPage(); await other.goto('/');
  await expect(other.getByRole('heading', { name: "You don't have access to this family tree" })).toBeVisible();

  const samCtx = await browser.newContext({ baseURL: E2E_ORIGIN }); await signIn(samCtx, { userId: 'test-sam', email: 'sam@example.com' });
  const s = await samCtx.newPage(); await s.goto('/');
  await expect(s.getByText('Local owner invited you to the family tree as an editor.')).toBeVisible();
  await s.getByRole('button', { name: 'Join the family tree' }).click();
  await expect(s.getByRole('heading', { name: 'Adam Aziz' })).toBeVisible();
  expect(await row('sam@example.com')).toEqual({ role: 'editor', status: 'active', clerk_user_id: 'test-sam' });

  await o.reload();
  await o.getByRole('row', { name: /Sam Example/ }).getByRole('combobox').selectOption('viewer');
  await expect(o.getByText('Sam Example is now view-only.')).toBeVisible();
  expect((await row('sam@example.com')).role).toBe('viewer');
  await s.goto('/history');
  await expect(s.getByText("You don't have permission to see this.")).toBeVisible();

  await o.getByRole('row', { name: /Sam Example/ }).getByRole('button', { name: 'Remove' }).click();
  await o.getByRole('button', { name: 'Confirm: remove Sam Example' }).click();
  await expect(o.getByText('Sam Example has been removed.')).toBeVisible();
  expect((await row('sam@example.com')).status).toBe('removed');
  await s.goto('/');
  await expect(s.getByRole('heading', { name: "You don't have access to this family tree" })).toBeVisible();
  expect(await s.content()).not.toContain('Aziz');
});
test('someone who signed in with the wrong account can switch to the invited one in the same browser', async ({ browser }) => {
  const owner = await browser.newContext({ baseURL: E2E_ORIGIN }); await signIn(owner, 'owner');
  const o = await owner.newPage(); await o.goto('/members');
  await o.getByLabel('Name').fill('Sam Example'); await o.getByLabel('Email address').fill('sam@example.com');
  await o.getByLabel('View-only').check(); await o.getByRole('button', { name: 'Send invitation' }).click();
  await expect(o.getByText('Invitation sent to sam@example.com.')).toBeVisible();

  const ctx = await browser.newContext({ baseURL: E2E_ORIGIN }); await signIn(ctx, { userId: 'test-wrong', email: 'wrong@example.com' });
  const p = await ctx.newPage(); await p.goto('/');
  await expect(p.getByRole('heading', { name: "You don't have access to this family tree" })).toBeVisible();
  expect(await p.content()).not.toContain('Aziz');
  await expect(p.getByRole('link', { name: 'Members' })).toHaveCount(0);   // no member navigation on this screen
  await p.getByRole('button', { name: 'Sign in with a different account' }).click();
  await expect(p.getByRole('heading', { name: 'Sign in to see the family tree' })).toBeVisible();
  await signIn(ctx, { userId: 'test-sam', email: 'sam@example.com' });      // the same browser profile, other account
  await p.goto('/');
  await expect(p.getByRole('heading', { name: "You've been invited" })).toBeVisible();
  await expect(p.getByRole('button', { name: 'Sign in with a different account' })).toBeVisible();
});
test('a Join button left open after the owner changed the role does not join, and shows the new role', async ({ browser }) => {
  const owner = await browser.newContext({ baseURL: E2E_ORIGIN }); await signIn(owner, 'owner');
  const o = await owner.newPage(); await o.goto('/members');
  await o.getByLabel('Name').fill('Sam Example'); await o.getByLabel('Email address').fill('sam@example.com');
  await o.getByLabel('View-only').check(); await o.getByRole('button', { name: 'Send invitation' }).click();
  await expect(o.getByText('Invitation sent to sam@example.com.')).toBeVisible();

  const ctx = await browser.newContext({ baseURL: E2E_ORIGIN }); await signIn(ctx, { userId: 'test-sam', email: 'sam@example.com' });
  const s = await ctx.newPage(); await s.goto('/');
  await expect(s.getByText('as a view-only member')).toBeVisible();

  await o.reload();
  await o.getByRole('row', { name: /Sam Example/ }).getByRole('combobox').selectOption('editor');
  await expect(o.getByText('Sam Example is now an editor.')).toBeVisible();

  await s.getByRole('button', { name: 'Join the family tree' }).click();
  await expect(s.getByText('This invitation has changed. Here is the current one.')).toBeVisible();
  await expect(s.getByText('as an editor')).toBeVisible();
  expect(await row('sam@example.com')).toEqual({ role: 'editor', status: 'invited', clerk_user_id: null });
});
test('the only owner cannot remove themselves', async ({ page, context }) => {
  await signIn(context, 'owner');
  await page.goto('/members');
  await page.getByRole('row', { name: /Local owner/ }).getByRole('button', { name: 'Remove' }).click();
  await page.getByRole('button', { name: 'Confirm: remove Local owner' }).click();
  await expect(page.getByText('There must always be at least one owner. Make someone else an owner first.')).toBeVisible();
  expect((await row('owner@example.com')).status).toBe('active');
});
