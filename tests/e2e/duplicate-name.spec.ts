import { expect, test } from '@playwright/test';
import { resetE2eDatabase } from './reset';
import { signIn } from './sign-in';

test.beforeEach(async ({ context }) => { await resetE2eDatabase(); await signIn(context, 'owner'); });

for (const [size, viewport] of [['a phone', { width: 390, height: 664 }], ['a computer', { width: 1400, height: 900 }]] as const) {
  for (const [save, staysOpen] of [['Save', false], ['Save and add another', true]] as const) {
    test(`on ${size}, a repeated name can be confirmed next to the message after ${save}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto('/');
      if (viewport.width < 768) await page.getByTestId('panel').getByRole('heading', { name: 'Adam Aziz' }).click();   // opens the panel
      await page.getByRole('button', { name: 'Add relative', exact: true }).click();
      const name = page.getByRole('textbox', { name: 'Name', exact: true });
      await name.fill('Adam Aziz');
      await page.getByRole('button', { name: save, exact: true }).click();
      const message = page.getByText('A person already uses that name.');
      await expect(message).toBeInViewport();
      const confirm = page.getByRole('button', { name: 'Save as a new person' });
      await expect(confirm).toBeInViewport();
      expect((await confirm.boundingBox())!.width).toBeLessThan(200);   // as wide as its words, not the panel
      await confirm.click();
      if (staysOpen) {
        await expect(page.getByText('Saved.')).toBeVisible();
        await expect(name).toHaveValue('');
      } else await expect(page.getByRole('heading', { name: 'Adam Aziz' })).toBeVisible();
      await expect(confirm).toHaveCount(0);
    });
  }
}
