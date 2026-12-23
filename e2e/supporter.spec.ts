import { expect, test } from '@playwright/test';
import { register, uid } from './helpers.ts';

test('Supporter page: PayNow QR with my reference, Telegram message', async ({ page }) => {
  await page.goto('/register');
  const id = `sam_${uid()}`;
  await register(page, 'Sam', id);
  await page.goto('/account');
  await page.route(
    '**/api/v1/supporter/paynow',
    (route) => route.fulfill({ status: 503, json: { error: { message: 'Payment unavailable' } } }),
    { times: 1 },
  );
  await page.getByRole('link', { name: '💛 Support' }).click();
  await expect(page.getByRole('heading', { name: 'Become a Supporter' })).toBeVisible();
  await expect(page.getByText('Payment unavailable')).toBeVisible();
  await expect(page.getByTestId('supporter-perks')).toBeVisible();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText(/chip in S\$5 towards development/)).toBeVisible(); // spacing around the amount
  await expect(page.getByTestId('supporter-perks')).toContainText('Export trips');
  const ref = (await page.getByTestId('paynow-reference').textContent())!;
  expect(ref).toMatch(/^CHICKAA-[A-Z2-9]{8}$/);
  await expect(page.getByTestId('paynow-qr').locator('svg')).toBeVisible();
  const href = (await page.getByTestId('telegram-link').getAttribute('href'))!;
  expect(href.startsWith('https://t.me/mashpotatas?text=')).toBe(true);
  expect(decodeURIComponent(href)).toContain(ref);
  await page.getByLabel(/Gift lifetime Supporter/).check();
  await expect(page.getByTestId('paynow-qr')).toHaveCount(0);
  await page.getByLabel(/Friend’s ChickAA user ID/).fill('friend.123');
  await expect(page.getByTestId('telegram-link')).toHaveAttribute('href', /%40friend.123/);
  expect(decodeURIComponent(href)).toContain(
    `Just transferred you S$5 to show my support for ChickAA\nHere is my reference code: ${ref}\nThank you!`,
  );
});
test('feature comparison shows limits, badge and access on a narrow phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 740 });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/');
  await page.getByText('Compare free & Supporter features').click();
  const table = page.getByRole('table', { name: 'Compare free & Supporter features' });
  await expect(table.getByRole('row', { name: 'Receipt photos per expense 1 5' })).toBeVisible();
  await expect(table.getByRole('row', { name: /Supporter badge/ })).toContainText('Not includedIncluded');
  await expect(table.getByRole('row', { name: /Unlimited receipt scans/ }).getByText('Included', { exact: true })).toHaveCount(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  const pdf = await page.request.get('/ChickAA-Features.pdf');
  expect((await pdf.body()).subarray(0, 4).toString()).toBe('%PDF');
});
