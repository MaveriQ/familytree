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
  await page.getByLabel('Information source (optional)').fill('Conversation with a relative');
  await page.getByRole('combobox', { name: 'Sex', exact: true }).selectOption({ label: 'Female' });
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'New Example' })).toBeVisible();
  await expect(page.getByTestId('panel').getByRole('definition').filter({ hasText: /^Female$/ })).toBeVisible();
  await page.goto('/history');
  const row = page.getByRole('row').filter({ hasText: 'Added sibling of Noor Aziz' });
  await expect(row.getByRole('cell', { name: 'Local owner' })).toBeVisible();
  await expect(row.getByRole('cell', { name: 'Conversation with a relative' })).toBeVisible();
});

test('an editor submits a conflicting name and the owner approves it from History', async ({ page, browser }) => {
  const { E2E_ORIGIN } = await import('./origin');
  const otherContext = await browser.newContext({ baseURL: E2E_ORIGIN });
  await signIn(otherContext, 'editor');
  const other = await otherContext.newPage();
  try {
    for (const tab of [page, other]) {
      await tab.goto('/');
      await tab.getByRole('button', { name: 'Details and facts', exact: true }).click();
      await tab.getByRole('button', { name: 'Edit Name', exact: true }).click();
    }
    await page.getByRole('textbox', { name: 'Name', exact: true }).fill('First Example');
    await page.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'First Example' })).toBeVisible();

    await other.getByRole('textbox', { name: 'Name', exact: true }).fill('Second Example');
    await other.getByLabel('Information source (optional)').fill('Family register');
    await other.getByRole('button', { name: 'Save', exact: true }).click();
    await expect(other.getByRole('group', { name: 'Compare saved and proposed values' })).toContainText('First Example');
    await other.getByRole('button', { name: 'Use my changes' }).click();
    await expect(other.getByText('Submitted for owner approval.')).toBeVisible();
    await expect(other.getByRole('heading', { name: 'First Example' })).toBeVisible();
    await other.goto('/history?tab=submissions');
    await expect(other.getByText('Local editor ·', { exact: false })).toContainText('pending');
    await page.goto('/history?tab=approvals');
    await expect(page.getByRole('cell', { name: 'Second Example', exact: true })).toBeVisible();
    await page.getByRole('checkbox', { name: /I reviewed/ }).check();
    await page.getByRole('button', { name: 'Approve', exact: true }).click();
    await expect(page.getByText('No proposals to show.')).toBeVisible();
    await page.goto('/history');
    const sourcedEdit = page.getByRole('row').filter({ hasText: 'Family register' });
    await expect(sourcedEdit.getByRole('cell', { name: /Local editor.*Approved by Local owner/ })).toBeVisible();
    await page.getByRole('row').filter({ hasText: 'Edited family tree details' }).nth(1).getByRole('button', { name: 'Undo' }).click();
    const earlier = page.getByRole('group').filter({ hasText: 'Restore the earlier value' });
    await expect(earlier).toContainText('Second Example');
    await earlier.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Confirm undo' }).click();
    await expect(page.getByText('Undid change', { exact: false })).toBeVisible();
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Adam Aziz' })).toBeVisible();
  } finally {
    await otherContext.close();
  }
});

test('adding a sibling closes the relationship panel for the previous selection', async ({ page }) => {
  await page.goto('/');
  const panel = page.getByTestId('panel');
  await panel.getByRole('button', { name: 'Family links', exact: true }).click();
  await panel.getByRole('button', { name: /· \d+ children/ }).first().click();
  await expect(panel.getByText('Relationship details', { exact: true })).toBeVisible();

  await panel.getByRole('button', { name: 'Add relative', exact: true }).click();
  await panel.getByRole('textbox', { name: 'Name', exact: true }).fill('Sibling Example');
  await panel.getByRole('button', { name: 'Save', exact: true }).click();

  await expect(panel.getByRole('heading', { name: 'Sibling Example' })).toBeVisible();
  await expect(panel.getByText('Relationship details', { exact: true })).toHaveCount(0);
});

test('Add a fact can add and edit a person’s sex', async ({ page }) => {
  await page.goto('/');
  const panel = page.getByTestId('panel');
  await panel.getByRole('button', { name: 'Add relative', exact: true }).click();
  await panel.getByRole('textbox', { name: 'Name', exact: true }).fill('Name Only Example');
  await expect(panel.getByRole('combobox', { name: 'Sex', exact: true })).toHaveValue('U');
  await panel.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(panel.getByRole('heading', { name: 'Name Only Example' })).toBeVisible();
  await panel.getByRole('button', { name: 'Details and facts', exact: true }).click();
  const addFact = panel.getByRole('combobox', { name: 'Add a fact', exact: true });
  await addFact.selectOption({ label: 'Sex' });
  await panel.getByRole('combobox', { name: 'Sex', exact: true }).selectOption({ label: 'Female' });
  await panel.getByLabel('Information source (optional)').fill('Birth registration');
  await panel.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(panel.getByRole('definition').filter({ hasText: /^Female$/ })).toBeVisible();
  await addFact.selectOption({ label: 'Sex' });
  await expect(panel.getByRole('combobox', { name: 'Sex', exact: true })).toHaveValue('F');
  await panel.getByRole('combobox', { name: 'Sex', exact: true }).selectOption({ label: 'Other' });
  await panel.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(panel.getByRole('definition').filter({ hasText: /^Other$/ })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Edit Sex', exact: true })).toHaveCount(1);
  await page.goto('/history');
  await expect(page.getByRole('row').filter({ hasText: 'Edited family tree details' }).nth(1))
    .toContainText('Birth registration');
});

test('More actions opens merge and deletion reviews without changing the tree', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  const panel = page.getByTestId('panel');
  const menu = page.getByRole('group', { name: 'Tree actions' });
  const more = panel.getByRole('button', { name: 'More actions' });
  await more.click();
  await menu.getByRole('button', { name: 'Merge…' }).click();
  await expect(panel.getByRole('region', { name: 'Merge review' })).toBeVisible();
  await more.click();
  await menu.getByRole('button', { name: 'Delete…' }).click();
  await expect(panel.getByRole('button', { name: 'Review deletion' })).toBeVisible();
  await expect(panel.getByRole('region', { name: 'Merge review' })).toBeHidden();
  await panel.getByRole('button', { name: 'Close' }).click();
  await expect(panel.getByRole('button', { name: 'Review deletion' })).toBeHidden();
  await expect(panel.getByRole('heading', { name: 'Adam Aziz' })).toBeVisible();
});

test('view-only members can browse relatives without seeing editing actions', async ({ page, context }) => {
  await signIn(context, 'viewer');
  await page.goto('/');
  const panel = page.getByTestId('panel');
  await expect(panel.getByRole('button', { name: 'Family links' })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Add relative' })).toHaveCount(0);
  await panel.getByRole('button', { name: 'More actions' }).click();
  const menu = page.getByRole('group', { name: 'Tree actions' });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('button', { name: /Merge|Delete|Add relative|Edit details/ })).toHaveCount(0);
});
