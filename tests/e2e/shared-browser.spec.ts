import { expect, test } from '@playwright/test';
import { resetE2eDatabase } from './reset';
import { signIn } from './sign-in';
import { chooseSelf } from './settings-helpers';

test.beforeEach(async () => { await resetE2eDatabase(); });

test('Home Person does not follow the browser to another account, and each account keeps its own', async ({ page, context }) => {
  await signIn(context, 'owner');
  await page.goto('/');
  await chooseSelf(page, 'Adam Aziz');
  await signIn(context, 'viewer');
  await page.reload();
  await expect(page.getByRole('link', { name: 'Members' })).toHaveCount(0);
  await page.getByTestId('tree').getByRole('button', { name: 'Salma Aziz', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Salma Aziz' })).toBeVisible();
  await expect(page.getByText("your mother's sister")).toHaveCount(0);
  await signIn(context, 'owner');                       // back to the first account: its own choice is still there
  await page.reload();
  await page.getByTestId('tree').getByRole('button', { name: 'Salma Aziz', exact: true }).click();
  await expect(page.getByText("your mother's sister")).toBeVisible();
});

test('settings can clear the chosen person and set the default tree view', async ({ page, context }) => {
  await signIn(context, 'owner');
  await page.goto('/');
  await chooseSelf(page, 'Noor Aziz');
  await expect(page.getByRole('heading', { name: 'Noor Aziz' })).toBeVisible();
  for (const view of ['Around a person', 'Whole tree']) {
    await page.getByRole('button', { name: view }).click();
    await page.getByTestId('tree').getByRole('button', { name: 'Adam Aziz', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Adam Aziz' })).toBeVisible();
    await page.getByRole('button', { name: 'Home Person' }).click();
    await expect(page.getByRole('heading', { name: 'Noor Aziz' })).toBeVisible();
  }
  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByRole('button', { name: 'Clear selection' }).click();
  await expect(page.getByText('No person selected')).toBeVisible();
  await page.getByLabel('Default tree view').selectOption('whole');
  await page.getByRole('link', { name: 'Tree', exact: true }).click();
  // With none of their own, the icon goes to the starting person, and nothing is worded as "your ...".
  await page.getByTestId('tree').getByRole('button', { name: 'Noor Aziz', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Noor Aziz' })).toBeVisible();
  await expect(page.getByText(/^your /)).toHaveCount(0);
  await page.getByRole('button', { name: 'Home Person' }).click();
  await expect(page.getByRole('button', { name: 'Whole tree' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('heading', { name: 'Adam Aziz' })).toBeVisible();
});

test('a choice saved in the browser moves to the account, and Clear stays cleared', async ({ page, context }) => {
  await signIn(context, 'owner');
  await page.goto('/settings');
  // The key the app used before the server kept this.
  const key = await page.getByTestId('home-person-key').getAttribute('data-key');
  await page.evaluate((k) => window.localStorage.setItem(k!, 'I1'), key);
  await page.reload();
  await expect(page.getByRole('status').filter({ hasText: 'Selected person:' })).toBeVisible();
  await expect.poll(() => page.evaluate((k) => window.localStorage.getItem(k!), key)).toBeNull();
  await page.getByRole('button', { name: 'Clear selection' }).click();
  await expect(page.getByText('No person selected')).toBeVisible();
  await page.evaluate((k) => window.localStorage.setItem(k!, 'I1'), key);     // a stale value from another day
  await page.reload();
  await expect.poll(() => page.evaluate((k) => window.localStorage.getItem(k!), key)).toBeNull();
  await expect(page.getByText('No person selected')).toBeVisible();
});
