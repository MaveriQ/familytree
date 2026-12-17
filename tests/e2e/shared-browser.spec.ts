import { expect, test } from '@playwright/test';
import { resetE2eDatabase } from './reset';
import { signIn } from './sign-in';

test.beforeEach(async () => { await resetE2eDatabase(); });

test('"This is me" does not follow the browser to another account, and each account keeps its own', async ({ page, context }) => {
  await signIn(context, 'owner');
  await page.goto('/');
  await page.getByRole('button', { name: 'This is me' }).click();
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
