import { expect, test } from '@playwright/test';
import { resetE2eDatabase } from './reset';
import { signIn } from './sign-in';

test.beforeEach(async ({ context }) => {
  await resetE2eDatabase();
  await signIn(context, 'owner');
});

test('search selects a person and the context menu can open the relative form', async ({ page }) => {
  await page.goto('/');
  const search = page.getByRole('combobox', { name: 'Find a person' });
  await search.fill('Noor Aziz');
  await expect(page.getByRole('option').filter({ hasText: 'Noor Aziz' })).toBeVisible();
  await search.press('ArrowDown');
  await search.press('Enter');
  await expect(page.getByRole('heading', { name: 'Noor Aziz' })).toBeVisible();
  await page.getByTestId('tree').getByRole('button', { name: 'Noor Aziz', exact: true }).click({ button: 'right' });
  await page.getByRole('group', { name: 'Tree actions' }).getByRole('button', { name: 'Add relative' }).click();
  await page.getByRole('textbox', { name: 'Name', exact: true }).fill('New Example');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'New Example' })).toBeVisible();
});
