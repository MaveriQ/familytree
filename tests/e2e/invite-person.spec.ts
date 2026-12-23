import { expect, test, type Page } from '@playwright/test';
import { E2E_ORIGIN } from './origin';
import { resetE2eDatabase } from './reset';
import { signIn } from './sign-in';

test.beforeEach(async () => { await resetE2eDatabase(); });

const form = async (page: Page) => {
  await page.goto('/members');
  return {
    name: page.getByRole('textbox', { name: 'Name' }),
    check: page.getByRole('img', { name: 'In the tree' }),
    cross: page.getByText('Not in the tree'),
    pick: page.getByText('Pick the right person'),
    send: page.getByRole('button', { name: 'Send invitation' }),
  };
};

test('the name is checked against the tree while it is typed', async ({ page, context }) => {
  await signIn(context, 'owner');
  const f = await form(page);
  await f.name.fill('Adam Aziz');
  await expect(f.check).toBeVisible();
  await f.name.fill('Zzyzx Nobody');
  await expect(f.cross).toBeVisible();
  await expect(f.check).toHaveCount(0);
  await expect(f.send).toBeEnabled();
  await f.name.fill('Aziz');
  await expect(f.pick).toBeVisible();
  await expect(f.check).toHaveCount(0);
  await expect(f.cross).toHaveCount(0);
  const salma = page.getByRole('listbox', { name: 'Matching people' }).getByRole('button', { name: /^Salma Aziz/ });
  await expect(salma).toContainText('Parents');
  await salma.click();
  await expect(f.name).toHaveValue('Salma Aziz');
  await expect(f.check).toBeVisible();
  await f.name.fill('Salma Azi');
  await expect(f.check).toHaveCount(0);
});

test('a failing search shows neither mark', async ({ page, context }) => {
  await signIn(context, 'owner');
  const f = await form(page);
  await page.route('**/members', (route) => route.request().method() === 'POST' ? route.abort() : route.continue());
  await f.name.fill('Adam Aziz');
  await expect(page.getByText('Search is unavailable. Try again.')).toBeVisible();
  await expect(f.check).toHaveCount(0);
  await expect(f.cross).toHaveCount(0);
});

test('an invitee joins with the linked person as Home Person, centred on them', async ({ browser }) => {
  const ownerCtx = await browser.newContext({ baseURL: E2E_ORIGIN }); await signIn(ownerCtx, 'owner');
  const f = await form(await ownerCtx.newPage());
  const o = ownerCtx.pages()[0];
  await f.name.fill('Salma Aziz');
  await expect(f.check).toBeVisible();
  await o.getByLabel('Email address').fill('salma@example.com');
  await o.getByLabel('View-only').check();
  await f.send.click();
  await expect(o.getByText('Invitation sent to salma@example.com.')).toBeVisible();
  await expect(f.name).toHaveValue('');
  await expect(f.check).toHaveCount(0);

  const ctx = await browser.newContext({ baseURL: E2E_ORIGIN }); await signIn(ctx, { userId: 'test-salma', email: 'salma@example.com' });
  const p = await ctx.newPage(); await p.goto('/');
  await p.getByRole('button', { name: 'Join the family tree' }).click();
  await expect(p.getByRole('heading', { name: 'Salma Aziz' })).toBeVisible();   // not the starting person, Adam
  await p.getByTestId('tree').getByRole('button', { name: 'Huda Aziz', exact: true }).click();
  await expect(p.getByText('your mother', { exact: true })).toBeVisible();
  await p.getByRole('button', { name: 'Home Person' }).click();
  await expect(p.getByRole('heading', { name: 'Salma Aziz' })).toBeVisible();
});
