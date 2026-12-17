import { expect, test, type Page } from '@playwright/test';

const box = (p: Page, name: string) => p.getByTestId('tree').getByRole('button', { name, exact: true });
test('opens on a person and moves', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'Adam Aziz' })).toBeVisible();
  await expect(page.getByText('married · first cousins')).toBeVisible();
  await expect(box(page, 'Omar Aziz')).toHaveCount(1);
  await box(page, 'Noor Aziz').click();
  await expect(page.getByRole('heading', { name: 'Noor Aziz' })).toBeVisible();
});
test('relationship to me survives a reload', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'This is me' }).click();
  await page.reload();
  await box(page, 'Salma Aziz').click();
  await expect(page.getByText("your mother's sister")).toBeVisible();
});
test('a label explains itself', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'married · first cousins' }).click();
  await expect(page.getByTestId('panel')).toContainText('Rana Aziz and Salma Aziz are sisters');
});
test('switching views', async ({ page }) => {
  await page.goto('/');
  await box(page, 'Tariq Aziz').click();
  await expect(page.getByRole('heading', { name: 'Tariq Aziz' })).toBeVisible();
  await expect(box(page, 'Noor Aziz')).toHaveCount(0);
  await page.getByRole('button', { name: 'Whole tree' }).click();
  const people = page.getByTestId('tree').locator('[data-person]');
  await expect(people).toHaveCount(17);
  expect(new Set(await people.evaluateAll(els => els.map(e => e.getAttribute('data-person')))).size).toBe(17);
  await box(page, 'Noor Aziz').click();
  await expect(page.getByRole('heading', { name: 'Noor Aziz' })).toBeVisible();
  await expect(people).toHaveCount(17);
  await page.getByRole('button', { name: 'Around a person' }).click();
  await expect(page.getByRole('heading', { name: 'Noor Aziz' })).toBeVisible();
  await expect(box(page, 'Noor Aziz')).toHaveCount(1);
});
test('marriages are not assumed', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'This is me' }).click();
  await box(page, 'یوسف خان').click();
  await expect(page.getByText("your mother's sister's partner")).toBeVisible();
  await expect(page.getByText('1 couple has no marriage recorded')).toBeVisible();
  await page.getByRole('button', { name: 'Show them as married' }).click();
  await expect(page.getByText("your mother's sister's husband")).toBeVisible();
});
test('long and Urdu names stay inside their boxes', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Whole tree' }).click();
  await expect(box(page, 'یوسف خان')).toHaveAttribute('dir', 'auto');
  const spills = await page.locator('[data-person]').evaluateAll(els => els.filter(e => e.scrollWidth > e.clientWidth + 1).length);
  expect(spills).toBe(0);
});
test('phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const panel = await page.getByTestId('panel').boundingBox();
  expect(panel!.y).toBeGreaterThan(400);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.getByRole('button', { name: '7 brothers & sisters' }).click();
  await expect(box(page, 'Sara Aziz')).toHaveCount(1);
  await page.getByTestId('panel').getByRole('heading', { name: 'Adam Aziz' }).click(); // opens the panel
  await page.getByTestId('panel').getByRole('button', { name: 'Rana Aziz' }).click();
  await expect(page.getByRole('heading', { name: 'Rana Aziz' })).toBeVisible();
});
test('lines are drawn underneath boxes and pills', async ({ page }) => {
  await page.goto('/');
  await box(page, 'Tariq Aziz').click(); // Adam gets a pill under his box
  await expect(page.getByTestId('tree').getByRole('button', { name: /partner and 1 child/ })).toBeVisible();
  const layers = await page.evaluate(() => {
    const z = (el: Element | null) => (el ? Number.parseInt(getComputedStyle(el).zIndex, 10) : NaN);
    const pill = [...document.querySelectorAll('.pill')][0];
    return { node: z(pill.closest('.react-flow__node')), lines: z(document.querySelector('.react-flow__viewport-portal')) || 0 };
  });
  expect(layers.node).toBeGreaterThan(layers.lines);
});
