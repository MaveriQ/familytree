import { expect, test } from '@playwright/test';
import { resetE2eDatabase } from './reset';
import { signIn } from './sign-in';

// The tree holds sample.ged; each test starts from it again, and the last one leaves it that way for viewer.spec.ts.
test.beforeEach(async ({ context }) => { await resetE2eDatabase(); await signIn(context, 'owner'); });
test.afterAll(() => resetE2eDatabase());

test('import the second file: four questions, review, apply, and a second import changes nothing', async ({ page }) => {
  await page.goto('/import');
  await page.getByLabel('Choose a family file (.ged)').setInputFiles('tests/fixtures/second.ged');
  await expect(page.getByRole('heading', { name: 'Is this the same person?' })).toBeVisible();
  await expect(page.getByTestId('question')).toHaveCount(4);
  await expect(page.getByRole('button', { name: 'Apply import' })).toBeDisabled();    // nothing is answered for you
  for (const q of await page.getByTestId('question').all()) await q.getByRole('radio', { name: /^Same person as/ }).first().check();
  await expect(page.getByRole('button', { name: 'Apply import' })).toBeEnabled();
  await page.getByRole('button', { name: 'Apply import' }).click();
  await expect(page.getByText(/Imported 0 new people/)).toBeVisible();
  await page.goto('/import');
  await page.getByLabel('Choose a family file (.ged)').setInputFiles('tests/fixtures/second.ged');
  await expect(page.getByText('Nothing in this file is new.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Apply import' })).toHaveCount(0);
});
test('when nothing is new, a wrong automatic match can still be changed to a new person', async ({ page }) => {
  await page.goto('/import');
  await page.getByLabel('Choose a family file (.ged)').setInputFiles('tests/fixtures/sample.ged');
  await expect(page.getByText('Nothing in this file is new.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Apply import' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Change' }).first().click();
  await page.getByRole('radio', { name: 'A new person' }).first().check();
  await expect(page.getByRole('button', { name: 'Apply import' })).toBeVisible();
});
test('a file that is not a family file says why', async ({ page }) => {
  await page.goto('/import');
  await page.getByLabel('Choose a family file (.ged)').setInputFiles({ name: 'x.ged', mimeType: 'text/plain', buffer: Buffer.from('hello') });
  await expect(page.getByText(/Line 1 isn't in the form this kind of file uses/)).toBeVisible();
});
test('a death record has no default, and the couples are ticked one by one', async ({ page }) => {
  await page.goto('/import');
  await page.getByLabel('Choose a family file (.ged)').setInputFiles('tests/fixtures/death.ged');
  await expect(page.getByText(/Recorded as deceased in this file/).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Apply import' })).toBeDisabled();
  await expect(page.getByText(/This file has \d+ couples? with no marriage recorded/)).toBeVisible();
  for (const box of await page.getByRole('checkbox').all()) await expect(box).not.toBeChecked();
});
test('export offers both versions and the living choice', async ({ page }) => {
  await page.goto('/export');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download' }).click()]);
  expect(download.suggestedFilename()).toMatch(/^family-tree-\d{4}-\d{2}-\d{2}-7\.0\.ged$/);
  await page.getByLabel(/Without living people/).check();
  await page.getByLabel(/Older \(5\.5\.1\)/).check();
  const [other] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Download' }).click()]);
  expect(other.suggestedFilename()).toMatch(/-5\.5\.1-without-living\.ged$/);
});
test('marking people deceased from the list', async ({ page }) => {
  await page.goto('/living');
  await page.getByRole('checkbox', { name: 'Mark Tariq Aziz as deceased' }).check();
  await page.getByRole('button', { name: 'Mark selected as deceased' }).click();
  await expect(page.getByText('Marked 1 person as deceased')).toBeVisible();
  await page.goto('/history');
  await expect(page.getByText('Marked 1 person as deceased')).toBeVisible();
});
test('the tree has links to the other pages, and the phone bar still keeps the selected person clear', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  for (const name of ['Import', 'Export', 'Living people', 'History']) await expect(page.getByRole('link', { name })).toBeVisible();
  await page.getByRole('button', { name: 'married · first cousins' }).click();
  const overlap = await page.evaluate(() => {
    const t = document.querySelector('.canvas-tools')!.getBoundingClientRect(), s = document.querySelector('[data-person].selected')!.getBoundingClientRect();
    return t.left < s.right && s.left < t.right && t.top < s.bottom && s.top < t.bottom;
  });
  expect(overlap).toBe(false);
});

const gedcom = (...l: string[]) => Buffer.from(['0 HEAD', '1 GEDC', '2 VERS 5.5.1', '1 CHAR UTF-8', ...l, '0 TRLR'].join('\n'));
const exported = async (page: import('@playwright/test').Page) => (await page.request.get('/api/export?version=7.0&living=include')).text();

test('changing a match keeps unrelated answers, forgets the death answer and the marriage tick, and what is saved matches', async ({ page }) => {
  // two candidates the second file's "Quinn" could be
  await page.goto('/import');
  await page.getByLabel('Choose a family file (.ged)').setInputFiles({ name: 'quinns.ged', mimeType: 'text/plain',
    buffer: gedcom('0 @I1@ INDI', '1 NAME Quinn /Alpha/', '1 SEX F', '0 @I2@ INDI', '1 NAME Quinn /Beta/', '1 SEX F') });
  await page.getByRole('button', { name: 'Apply import' }).click();
  await expect(page.getByText(/Imported 2 new people/)).toBeVisible();

  await page.goto('/import');
  await page.getByLabel('Choose a family file (.ged)').setInputFiles({ name: 'more.ged', mimeType: 'text/plain',
    buffer: gedcom('0 @I7@ INDI', '1 NAME Adam /Aziz/', '1 SEX M', '1 OCCU Painter', '1 FAMS @F1@',
      '0 @I8@ INDI', '1 NAME Quinn', '1 SEX F', '1 DEAT Y', '1 FAMS @F1@', '0 @F1@ FAM', '1 HUSB @I7@', '1 WIFE @I8@') });
  const q = page.getByTestId('question');
  await expect(q).toHaveCount(1);
  const occupation = page.getByRole('row', { name: /Adam Aziz.*Occupation/ });
  const death = page.getByRole('row', { name: /Quinn.*Death/ });

  await q.getByRole('radio', { name: /^Same person as Quinn Alpha/ }).check();
  await expect(death).toBeVisible();
  await occupation.getByRole('radio', { name: 'Skip' }).check();
  await page.getByRole('checkbox', { name: /Adam Aziz and Quinn/ }).check();
  await death.getByRole('radio', { name: 'Add' }).check();
  await expect(page.getByRole('button', { name: 'Apply import' })).toBeEnabled();

  // a quick change of mind, before the first answer has come back
  await q.getByRole('radio', { name: /^Same person as Quinn Beta/ }).check();
  await q.getByRole('radio', { name: /^Same person as Quinn Alpha/ }).check();
  await q.getByRole('radio', { name: /^Same person as Quinn Beta/ }).check();

  await expect(occupation.getByRole('radio', { name: 'Skip' })).toBeChecked();            // unrelated answer kept
  await expect(page.getByRole('checkbox', { name: /Adam Aziz and Quinn/ })).not.toBeChecked();   // the partner changed
  await expect(death.getByRole('radio', { name: 'Add' })).not.toBeChecked();              // needs a fresh answer
  await expect(death.getByRole('radio', { name: 'Skip' })).not.toBeChecked();
  await expect(page.getByRole('button', { name: 'Apply import' })).toBeDisabled();

  await death.getByRole('radio', { name: 'Skip' }).check();
  await page.getByRole('button', { name: 'Apply import' }).click();
  await expect(page.getByText(/Imported 0 new people/)).toBeVisible();

  const text = await exported(page);
  expect(text).not.toMatch(/Painter/);          // skipped
  const beta = /0 @(\w+)@ INDI\n1 NAME Quinn \/?Beta/.exec(text)![1];
  const couple = text.split(/\n(?=0 )/).find((b) => b.includes(`1 WIFE @${beta}@`))!;
  expect(couple).toContain('1 HUSB');                                              // Adam and Beta are a couple now
  expect(couple).not.toMatch(/\n1 MARR/);                                          // the tick for Alpha was never carried over
  const person = text.split(/\n(?=0 )/).find((b) => b.startsWith(`0 @${beta}@ INDI`))!;
  expect(person).not.toMatch(/\n1 DEAT/);                                         // skipped
});
