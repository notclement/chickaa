import { expect, test, type Page } from '@playwright/test';
import { tripWithTwo } from './helpers.ts';

async function checkLayout(page: Page, name: string) {
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => document.documentElement.scrollWidth), name).toBeLessThanOrEqual(page.viewportSize()!.width);
  if (process.env.LAYOUT_PREVIEWS) {
    await page.screenshot({ path: `${process.env.LAYOUT_PREVIEWS}/${name}.png`, scale: 'css', fullPage: true });
  }
}

test('welcome and sign-in adapt to screen width and appearance', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: /Travel together/ })).toBeVisible();
  for (const width of [320, 375, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 812 });
    await page.emulateMedia({ colorScheme: width === 375 || width === 1024 ? 'dark' : 'light' });
    await checkLayout(page, `welcome-${width}`);
    for (const name of ['Create account', 'Log in']) {
      const link = page.getByRole('link', { name, exact: true });
      expect((await link.boundingBox())?.height).toBeGreaterThanOrEqual(44);
    }
  }
  await page.getByRole('link', { name: 'Log in', exact: true }).click();
  await expect(page.getByLabel('User ID')).toBeVisible();
  await checkLayout(page, 'login');
});

test('trip, list and payment code fit a narrow dark screen', async ({ page, browser }) => {
  const { bobCtx, name } = await tripWithTwo(page, browser, { name: 'Weekend in Kyoto' });
  await bobCtx.close();
  await page.setViewportSize({ width: 320, height: 740 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.getByTestId('my-balance')).toHaveText('settled up');
  await checkLayout(page, 'trip');
  await page.goto('/');
  await expect(page.getByRole('link', { name: new RegExp(name) })).toBeVisible();
  await checkLayout(page, 'trips');
  await page.goto('/supporter');
  const qr = page.getByTestId('paynow-qr');
  await expect(qr).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await checkLayout(page, 'supporter');
});
