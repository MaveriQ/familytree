import { expect, test, type Page } from '@playwright/test';
import { signIn } from './sign-in';
import { resetE2eDatabase } from './reset';
import { chooseSelf } from './settings-helpers';

// A Home Person is saved to the account, so each test starts from a fresh database.
test.beforeEach(async ({ context }) => { await resetE2eDatabase(); await signIn(context, 'owner'); });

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
  await chooseSelf(page, 'Adam Aziz');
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
test('marriages are not assumed, and there is no switch for them', async ({ page }) => {
  await page.goto('/');
  await chooseSelf(page, 'Adam Aziz');
  await box(page, 'یوسف خان').click();
  await expect(page.getByText("your mother's sister's partner")).toBeVisible();
  await expect(page.getByRole('button', { name: 'Show them as married' })).toHaveCount(0);
  await expect(page.getByText(/no marriage recorded/)).toHaveCount(0);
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
  await expect(page.getByTestId('panel').getByRole('button', { name: 'Adam Aziz' })).toHaveAttribute('aria-expanded', 'false');
  await expect(page.getByRole('group', { name: 'Person actions' })).toBeHidden();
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
  await expect(page.getByTestId('tree').getByRole('button', { name: /spouse and 1 child/ })).toBeVisible();
  const layers = await page.evaluate(() => {
    const z = (el: Element | null) => (el ? Number.parseInt(getComputedStyle(el).zIndex, 10) : NaN);
    const pill = [...document.querySelectorAll('.pill')][0];
    return { node: z(pill.closest('.react-flow__node')), lines: z(document.querySelector('.react-flow__viewport-portal')) || 0 };
  });
  expect(layers.node).toBeGreaterThan(layers.lines);
});

const selectedInView = async (page: Page) => {
  const canvas = (await page.getByTestId('tree').boundingBox())!;
  const b = (await page.locator('[data-person].selected').boundingBox())!;
  return b.x >= canvas.x - 1 && b.y >= canvas.y - 1 && b.x + b.width <= canvas.x + canvas.width + 1 && b.y + b.height <= canvas.y + canvas.height + 1;
};
test('opening the phone panel keeps the selected person in view', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await expect.poll(() => selectedInView(page)).toBe(true);
  await page.getByRole('button', { name: 'married · first cousins' }).click(); // opens the panel
  await expect(page.getByTestId('panel').getByText('are sisters')).toBeVisible();
  await expect.poll(() => selectedInView(page)).toBe(true);
  await page.getByTestId('panel').getByRole('button', { name: 'Adam Aziz' }).first().click(); // collapse again
  await expect.poll(() => selectedInView(page)).toBe(true);
});
test('narrowing the window keeps the selected person in view', async ({ page }) => {
  await page.goto('/');
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(() => selectedInView(page)).toBe(true);
});
test('choosing an off-screen person from the panel in the whole tree brings them into view', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Whole tree' }).click();
  await expect(page.getByTestId('tree').locator('[data-person]')).toHaveCount(17);
  for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Zoom in' }).click();
  await page.getByTestId('panel').getByRole('button', { name: 'Omar Aziz' }).or(page.getByTestId('panel').getByRole('button', { name: 'Tariq Aziz' })).first().click();
  await expect.poll(() => selectedInView(page)).toBe(true);
});
test('a new selection on the phone starts the panel at the top', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByTestId('panel').getByRole('heading', { name: 'Adam Aziz' }).click(); // open
  await page.getByTestId('panel').evaluate(el => { el.scrollTop = 400; });
  await page.getByTestId('panel').getByRole('button', { name: 'Rana Aziz' }).click();
  await expect(page.getByRole('heading', { name: 'Rana Aziz' })).toBeVisible();
  expect(await page.getByTestId('panel').evaluate(el => el.scrollTop)).toBe(0);
});
test('Home Person is a way back to a readable size after Fit', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await chooseSelf(page, 'Adam Aziz');
  await page.getByRole('button', { name: 'Whole tree' }).click();
  await expect(page.getByTestId('tree').locator('[data-person]')).toHaveCount(17);
  await page.getByRole('button', { name: 'Fit' }).click();
  const small = (await page.locator('[data-person].selected').boundingBox())!.width;
  await page.getByRole('button', { name: 'Home Person' }).click();
  await expect.poll(async () => (await page.locator('[data-person].selected').boundingBox())!.width).toBeGreaterThan(small * 1.2);
  await expect.poll(() => selectedInView(page)).toBe(true);
});
test('no denial for someone with no calculated relationship', async ({ page }) => {
  await page.goto('/');
  await box(page, 'یوسف خان').click();
  await chooseSelf(page, 'یوسف خان');
  const panel = page.getByTestId('panel');
  await panel.getByRole('button', { name: 'Noor Aziz' }).click();
  await panel.getByRole('button', { name: 'Adam Aziz' }).click();
  await panel.getByRole('button', { name: 'Tariq Aziz' }).click();
  await expect(page.getByRole('heading', { name: 'Tariq Aziz' })).toBeVisible();
  await expect(panel).not.toContainText('Not related by blood or marriage');
});

const overlaps = (a: { x: number; y: number; width: number; height: number }, b: typeof a) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const settled = async (page: Page) => expect.poll(async () => {
  const tools = (await page.locator('.canvas-tools').boundingBox())!;
  const sel = (await page.locator('[data-person].selected').boundingBox())!;
  const clear = { x: tools.x - 8, y: tools.y - 8, width: tools.width + 16, height: tools.height + 16 };
  return (await selectedInView(page)) && !overlaps(clear, sel);
}).toBe(true);
test('the zoom controls never cover the selected person', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByRole('button', { name: 'married · first cousins' }).click();
  await expect(page.getByTestId('panel').getByText('are sisters')).toBeVisible();
  await settled(page);
});
test('a small landscape phone keeps a usable canvas with the panel open', async ({ page }) => {
  await page.setViewportSize({ width: 667, height: 375 });
  await page.goto('/');
  await page.getByTestId('panel').getByRole('heading', { name: 'Adam Aziz' }).click(); // opens the panel
  const canvas = (await page.getByTestId('tree').boundingBox())!;
  expect(canvas.height).toBeGreaterThanOrEqual(168); // 45dvh of 375
  await settled(page);
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(375);
});
test('open the explanation, rotate, rotate back, then Fit', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await page.getByRole('button', { name: 'married · first cousins' }).click();
  await settled(page);
  await page.setViewportSize({ width: 667, height: 375 }); await settled(page);
  await page.setViewportSize({ width: 390, height: 844 }); await settled(page);
  await page.getByRole('button', { name: 'Fit' }).click();
  await settled(page);
  const panel = page.getByTestId('panel');
  await panel.evaluate(el => { el.scrollTop = 200; });
  expect(await panel.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
});

test('the zoom bar shows the zoom level and has a Home Person icon', async ({ page }) => {
  await page.goto('/');
  const bar = page.getByRole('group', { name: 'Tree zoom' });
  const level = bar.getByTestId('zoom-level');
  const percent = async () => `${Math.round(await canvasZoom(page) * 100)}%`;
  await expect.poll(async () => await level.textContent() === await percent()).toBe(true);
  const before = await level.textContent();
  await bar.getByRole('button', { name: 'Zoom out' }).click();
  await expect(level).not.toHaveText(before!);
  await expect.poll(async () => await level.textContent() === await percent()).toBe(true);
  await expect(bar.getByRole('button', { name: 'Fit' })).toHaveText('');
  await expect(bar.getByRole('button', { name: 'Home Person' })).toHaveText('');
  await expect(page.getByRole('button', { name: 'Selected person' })).toHaveCount(0);

  // Top right of the canvas, never on top of the tree totals, however narrow it gets.
  const totals = page.getByRole('group', { name: 'Tree totals' });
  for (const size of [{ width: 1400, height: 900 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(size);
    await expect.poll(async () => {
      const canvas = (await page.getByTestId('tree').boundingBox())!;
      const tools = (await page.locator('.canvas-tools').boundingBox())!;
      const counts = (await totals.boundingBox())!;
      return canvas.x + canvas.width - (tools.x + tools.width) <= 12 && tools.y - canvas.y <= 60 && !overlaps(tools, counts);
    }).toBe(true);
  }
});

test('the right panel resizes by drag and keyboard and remembers its width', async ({ page }) => {
  await page.goto('/');
  const divider = page.getByRole('separator', { name: 'Resize details panel' });
  const panel = page.getByTestId('panel');
  const width = async () => (await panel.boundingBox())?.width;
  await expect.poll(width).toBe(420);
  await expect.poll(() => selectedInView(page)).toBe(true);
  const grip = (await divider.boundingBox())!;
  const x = grip.x + grip.width / 2;
  const y = grip.y + grip.height / 2;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x - 60, y, { steps: 8 });
  await expect.poll(width).toBe(480);
  await page.mouse.up();
  await expect.poll(() => selectedInView(page)).toBe(true);

  await divider.press('ArrowLeft');
  await expect.poll(width).toBe(500);
  await expect(divider).toHaveAttribute('aria-valuenow', '500');
  await page.reload();
  await expect.poll(width).toBe(500);

  await page.setViewportSize({ width: 770, height: 820 });
  await expect.poll(width).toBe(458);
  await expect.poll(() => selectedInView(page)).toBe(true);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(divider).toBeHidden();
  await expect.poll(width).toBe(390);
  await page.setViewportSize({ width: 1400, height: 900 });
  await expect.poll(width).toBe(500);
  await divider.dblclick();
  await expect.poll(width).toBe(420);
});

test('the narrowest panel fits long names and the relative form', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('separator', { name: 'Resize details panel' }).press('Home');
  const panel = page.getByTestId('panel');
  await expect.poll(async () => (await panel.boundingBox())?.width).toBe(260);
  await panel.getByRole('button', { name: /^Bilal/ }).click();
  await expect(panel.getByRole('heading', { name: /^Bilal/ })).toBeVisible();
  await panel.getByRole('button', { name: 'Add relative' }).click();
  await expect(panel.getByRole('textbox', { name: 'Name', exact: true })).toBeVisible();
  expect(await panel.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0);
});

const canvasZoom = (page: Page) => page.locator('.react-flow__viewport').evaluate((element) =>
  new DOMMatrix(getComputedStyle(element).transform).a);

test('desktop trackpad pinches zoom in and out over a person', async ({ page }) => {
  await page.goto('/');
  const adam = box(page, 'Adam Aziz');
  const initial = await canvasZoom(page);
  const wheel = (deltaY: number) => adam.dispatchEvent('wheel', {
    deltaY, ctrlKey: true, bubbles: true, cancelable: true,
  });

  await wheel(-80);
  await expect.poll(() => canvasZoom(page)).toBeGreaterThan(initial);
  const zoomed = await canvasZoom(page);
  await wheel(80);
  await expect.poll(() => canvasZoom(page)).toBeLessThan(zoomed);
});

test('Safari trackpad gesture events zoom the canvas', async ({ page }) => {
  await page.goto('/');
  const adam = box(page, 'Adam Aziz');
  const initial = await canvasZoom(page);
  const gesture = (type: string, scale: number) => adam.evaluate((element, { type, scale }) => {
    const rect = element.getBoundingClientRect();
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, clientX: rect.x + rect.width / 2, clientY: rect.y + rect.height / 2 });
    Object.defineProperty(event, 'scale', { value: scale });
    return element.dispatchEvent(event);
  }, { type, scale });

  expect(await gesture('gesturestart', 1)).toBe(false);
  expect(await gesture('gesturechange', 1.25)).toBe(false);
  await expect.poll(() => canvasZoom(page)).toBeGreaterThan(initial);
  const zoomed = await canvasZoom(page);
  await gesture('gesturechange', 0.85);
  await expect.poll(() => canvasZoom(page)).toBeLessThan(zoomed);
  await gesture('gestureend', 0.85);
});

test.describe('touchscreen gestures', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });

  test('pinches that start on a person zoom the tree in and out', async ({ page, context }) => {
    await page.goto('/');
    const person = (await box(page, 'Adam Aziz').boundingBox())!;
    const x = Math.round(person.x + person.width / 2);
    const y = Math.round(person.y + person.height / 2);
    const client = await context.newCDPSession(page);
    const touch = (type: 'touchStart' | 'touchMove', distance: number) => client.send('Input.dispatchTouchEvent', {
      type, touchPoints: [{ x: x - distance, y, id: 0 }, { x: x + distance, y, id: 1 }],
    });

    const initial = await canvasZoom(page);
    await touch('touchStart', 20);
    await touch('touchMove', 42);
    await expect.poll(() => canvasZoom(page)).toBeGreaterThan(initial);
    const zoomed = await canvasZoom(page);
    await touch('touchMove', 16);
    await expect.poll(() => canvasZoom(page)).toBeLessThan(zoomed);
    await client.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    expect(await page.evaluate(() => window.visualViewport?.scale)).toBe(1);
    await page.getByRole('button', { name: 'Fit', exact: true }).tap();
    await box(page, 'Noor Aziz').tap();
    await expect(page.getByRole('heading', { name: 'Noor Aziz' })).toBeVisible();
  });
});
