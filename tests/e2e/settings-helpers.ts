import { expect, type Page } from '@playwright/test';

export async function chooseSelf(page: Page, name: string) {
  await page.getByRole('link', { name: 'Settings' }).click();
  const settings = page.getByRole('region', { name: 'Home Person' });
  await settings.getByRole('combobox', { name: 'Find a person' }).fill(name);
  await settings.getByRole('option').filter({ hasText: name }).click();
  await expect(settings.getByRole('status').filter({ hasText: 'Selected person:' })).toHaveText(`Selected person: ${name}`);
  await page.getByRole('link', { name: 'Tree', exact: true }).click();
}
