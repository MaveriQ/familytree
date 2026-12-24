import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import { sql } from 'kysely';
import { makeDb } from '../../src/db/client';
import { resetE2eDatabase } from './reset';
import { signIn } from './sign-in';

/** A member who has never seen the tour and whose Home Person is Omar Aziz (I1). */
async function unseen(id: string) {
  const d = makeDb(process.env.E2E_DATABASE_URL!);
  try { await sql`update members set tour_seen_at = null, home_person = 'I1' where id = ${id}`.execute(d); }
  finally { await d.destroy(); }
}
async function as(context: BrowserContext, who: 'owner' | 'viewer') {
  await unseen(`local-${who}`);
  await signIn(context, who);
}

test.beforeEach(async ({ context }) => {
  await resetE2eDatabase();
  await unseen('local-editor');
  await signIn(context, 'editor');
});

const card = (page: Page) => page.getByRole('dialog');
const next = (page: Page) => card(page).getByRole('button', { name: 'Next' }).click();
/** Loads the tree and waits until it is drawn, so "no dialog" means none is coming. */
async function open(page: Page, path = '/') {
  await page.goto(path);
  await expect(page.getByTestId('tree').locator('[data-person]').first()).toBeVisible();
}
const saved = (page: Page) => page.waitForResponse((r) => r.request().method() === 'POST' && r.ok());
const gotIt = (page: Page) => card(page).getByRole('button', { name: 'Got it' }).click();
/** Esc, which is Skip, then the popup that follows it closed. */
async function skip(page: Page) {
  const done = saved(page);
  await page.keyboard.press('Escape');
  await done;
  await gotIt(page);
  await expect(card(page)).toHaveCount(0);
}

test('a new editor is walked through five stops, once', async ({ page }) => {
  await open(page);
  await expect(card(page)).toContainText('1 of 5');
  await expect(card(page)).toContainText('This is you');
  await expect(card(page).getByRole('button', { name: 'Back' })).toBeDisabled();
  await next(page);
  await expect(card(page)).toContainText('Add relatives');
  await expect(page.locator('[data-tour="tab-add"]')).toHaveAttribute('aria-expanded', 'true');
  await next(page);
  await expect(card(page)).toContainText('Add facts');
  await expect(page.locator('[data-tour="add-fact"]')).toBeVisible();
  await next(page);
  await expect(card(page)).toContainText('Changes that need approval');
  await next(page);
  await expect(card(page)).toContainText('Set a password');
  const done = saved(page);
  await card(page).getByRole('button', { name: 'Finish' }).click();
  await done;
  await expect(card(page)).toHaveCount(0);
  await open(page);
  await expect(card(page)).toHaveCount(0);
});

for (const how of ['Skip', 'Escape'] as const) {
  test(`${how} says where to watch it again, and skips for good`, async ({ page }) => {
    await open(page);
    await expect(card(page)).toContainText('1 of 5');
    const done = saved(page);
    if (how === 'Skip') await card(page).getByRole('button', { name: 'Skip' }).click();
    else await page.keyboard.press('Escape');
    await done;
    await expect(card(page)).toContainText('choose Settings, then Show the tour again');
    await expect(card(page)).not.toContainText('of 5');
    await gotIt(page);
    await expect(card(page)).toHaveCount(0);
    await open(page);
    await expect(card(page)).toHaveCount(0);
  });
}

test('the popup alone counts as seen, and Escape closes it', async ({ page }) => {
  await open(page);
  const done = saved(page);
  await card(page).getByRole('button', { name: 'Skip' }).click();
  await done;
  await page.keyboard.press('Escape');
  await expect(card(page)).toHaveCount(0);
  await open(page);
  await expect(card(page)).toHaveCount(0);
});

test('owner and viewer get no tour', async ({ page, context }) => {
  for (const who of ['owner', 'viewer'] as const) {
    await as(context, who);
    await open(page);
    await expect(card(page)).toHaveCount(0);
  }
});

test('stop 1 points at the Home Person, whoever was asked for', async ({ page }) => {
  await open(page, '/?person=I4');
  await expect(card(page)).toContainText('This is you');
  await expect(page.locator('[data-person="I1"]')).toHaveAttribute('aria-current', 'true');
});

test('every card stays on a phone screen, also after rotating', async ({ page }) => {
  const onScreen = () => expect.poll(async () => {
    const box = await page.getByTestId('tour-card').boundingBox(), view = page.viewportSize()!;
    return !!box && box.x >= 0 && box.y >= 0 && box.x + box.width <= view.width && box.y + box.height <= view.height;
  }).toBe(true);
  await page.setViewportSize({ width: 375, height: 667 });
  await open(page);
  for (let stop = 1; stop <= 5; stop++) {
    await expect(card(page)).toContainText(`${stop} of 5`);
    await onScreen();
    if (stop === 3) {
      await page.setViewportSize({ width: 667, height: 375 });
      await onScreen();
      await page.setViewportSize({ width: 375, height: 667 });
    }
    if (stop < 5) await next(page);
  }
});

test('a failing server leaves the tour usable', async ({ page }) => {
  await open(page);
  await expect(card(page)).toBeVisible();
  await page.route('**/*', (route) => route.request().method() === 'POST' ? route.abort() : route.continue());
  await next(page);
  await next(page);
  await expect(card(page)).toContainText('Add facts');
  await expect(page.locator('[data-tour="add-fact"]')).toHaveCount(0);
  await next(page);
  await next(page);
  await card(page).getByRole('button', { name: 'Finish' }).click();
  await expect(card(page)).toHaveCount(0);
  await page.unroute('**/*');
  await open(page);
  await expect(card(page)).toContainText('1 of 5');
});

test('an editor can watch it again', async ({ page }) => {
  await open(page);
  await skip(page);
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Show the tour again' }).click();
  await expect(card(page)).toContainText('1 of 5');
  await expect(page).toHaveURL(/\/$/);
});

test('only editors are offered it', async ({ page, context }) => {
  for (const who of ['owner', 'viewer'] as const) {
    await as(context, who);
    await page.goto('/settings');
    await expect(page.getByRole('heading', { name: 'Home Person' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Show the tour again' })).toHaveCount(0);
  }
});

/** Stops 2 and 3 point inside the person panel, which is short on a phone held sideways. */
const inView = (page: Page, selector: string) => expect(page.locator(selector)).toBeInViewport({ ratio: 0.95 });

test('what a stop points at stays on screen on a phone held sideways', async ({ page }) => {
  await page.setViewportSize({ width: 667, height: 375 });
  await open(page);
  await next(page);
  await inView(page, '[data-tour="tab-add"]');
  await next(page);
  await inView(page, '[data-tour="add-fact"]');
});

test('the target is followed when the phone is rotated, also going back', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 667 });
  await open(page);
  await next(page);
  await next(page);
  await inView(page, '[data-tour="add-fact"]');
  await page.setViewportSize({ width: 667, height: 375 });
  await inView(page, '[data-tour="add-fact"]');
  await card(page).getByRole('button', { name: 'Back' }).click();
  await inView(page, '[data-tour="tab-add"]');
  await page.setViewportSize({ width: 375, height: 667 });
  await inView(page, '[data-tour="tab-add"]');
});

test('afterwards the person and view asked for are still shown', async ({ page }) => {
  await open(page, '/?person=I4');
  await expect(card(page)).toBeVisible();
  await skip(page);
  await expect(page.locator('[data-person="I4"]')).toHaveAttribute('aria-current', 'true');
});

test('a whole-tree default view comes back after the tour', async ({ page }) => {
  await open(page);
  await skip(page);
  await page.goto('/settings');
  await page.getByRole('combobox', { name: 'Default tree view' }).selectOption('whole');
  await page.getByRole('button', { name: 'Show the tour again' }).click();
  await expect(card(page)).toBeVisible();
  await skip(page);
  await expect(page.getByRole('button', { name: 'Whole tree' })).toHaveAttribute('aria-pressed', 'true');
});
