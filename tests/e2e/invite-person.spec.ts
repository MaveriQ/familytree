import { expect, test, type Page } from '@playwright/test';
import { E2E_ORIGIN } from './origin';
import { resetE2eDatabase } from './reset';
import { signIn } from './sign-in';
import { makeDb } from '../../src/db/client';
import { withAction } from '../../src/server/dal/action';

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

test('the invitation cannot be sent while the name is still being checked', async ({ page, context }) => {
  await signIn(context, 'owner');
  const f = await form(page);
  let release = () => {};
  const held = new Promise<void>((done) => { release = done; });
  await page.route('**/members', async (route) => { if (route.request().method() === 'POST') await held; await route.continue(); });
  await page.getByLabel('Email address').fill('salma@example.com');
  await f.name.fill('Salma Aziz');
  await expect(page.getByText('Checking…')).toBeVisible();
  await expect(f.send).toBeDisabled();
  release();
  await expect(f.check).toBeVisible();
  await expect(f.send).toBeEnabled();
});

test('a person removed before sending loses the check', async ({ page, context }) => {
  await signIn(context, 'owner');
  const f = await form(page);
  await page.getByLabel('Email address').fill('salma@example.com');
  await f.name.fill('Salma Aziz');
  await expect(f.check).toBeVisible();
  const d = makeDb(process.env.E2E_DATABASE_URL!);
  try {
    await withAction(d, { id: 'local-owner', role: 'owner' }, { kind: 'remove', summary: 'gone' }, async (tx) => {
      await tx.updateTable('people').set({ deleted_at: new Date() }).where('id', '=', 'I4').execute();
    });
  } finally { await d.destroy(); }
  await f.send.click();
  await expect(page.getByText('That person is no longer in the tree. Pick them again.')).toBeVisible();
  await expect(f.check).toHaveCount(0);
});

test('on a phone, the result of sending shows just below the button', async ({ page, context }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await signIn(context, 'owner');
  const f = await form(page);
  await f.name.fill('Zzyzx Nobody');
  await expect(f.cross).toBeVisible();
  await page.getByLabel('Email address').fill('zz@example.com');
  const sendAndFind = async (text: string) => {
    await f.send.click();
    const message = page.getByText(text);
    await expect(message).toBeInViewport();
    const button = (await f.send.boundingBox())!, box = (await message.boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(button.y + button.height);
    expect(box.y - (button.y + button.height)).toBeLessThan(60);
  };
  await sendAndFind('Invitation sent to zz@example.com.');
  await f.name.fill('Zzyzx Again');
  await expect(f.cross).toBeVisible();
  await page.getByLabel('Email address').fill('zz@example.com');
  await sendAndFind('zz@example.com has already been invited.');
});
