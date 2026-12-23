import { test, expect } from '@playwright/test';
import { tripWithTwo } from './helpers.ts';
test('free members review bank data, plan and export personal reports', async ({ page, browser }) => {
  const { tripUrl, bob, bobCtx } = await tripWithTwo(page, browser);
  await page.getByText(/Scan multiple receipts/).click();
  await page.getByLabel(/Bank CSV · debit/).setInputFiles({
    name: 'bank.csv',
    mimeType: 'text/csv',
    buffer: Buffer.from('Date,Description,Debit,Currency,Account\n2026-01-01,Airport taxi,30,SGD,secret123'),
  });
  await expect(page.getByRole('button', { name: 'Save 0 selected' })).toBeDisabled();
  await expect(page.locator('body')).not.toContainText('secret123');
  await page.getByLabel(/Include ·/).check();
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Save 1 selected' }).click();
  await expect(page.getByTestId('trip-total')).toContainText('30.00');
  await page.getByText(/My trip planner/).click();
  await page.getByLabel(/Savings goal/).fill('100');
  await page.getByLabel(/Already saved/).fill('30');
  await expect(page.getByText(/70.00 to go/)).toBeVisible();
  await page.getByLabel('Packing item').fill('Camera');
  await page.getByText('Add to checklist').click();
  await page.getByLabel('Camera').check();
  await page.getByText('Group tools & activity').click();
  await page.getByText(/Shared itinerary ·/).click();
  await page.getByLabel('Activity', { exact: true }).fill('Arrival');
  await page.getByLabel('Activity date').fill('2026-01-01');
  await page.getByLabel('Country', { exact: true }).fill('Japan');
  await page.getByLabel('Link expense').selectOption({ index: 1 });
  await page.getByLabel(/Estimated cost/).fill('35');
  await page.getByText('Add activity').click();
  await expect(page.getByText(/35.00 estimated/)).toBeVisible();
  await bob.goto(tripUrl);
  await bob.getByText('Group tools & activity').click();
  await bob.getByText(/Shared itinerary ·/).click();
  await expect(bob.getByText(/2026-01-01 · Arrival/)).toBeVisible();
  await expect(bob.getByText('Camera')).toHaveCount(0);
  await page.getByRole('link', { name: /Trip recap/ }).click();
  await page.getByLabel('Image template').selectOption('Lagoon story');
  await page.goto(tripUrl);
  await page.getByRole('link', { name: /Export/ }).click();
  await page.getByText('Reimbursement report').click();
  await page.getByLabel(/Airport taxi/).check();
  const download = page.waitForEvent('download');
  await page.getByText('Download reimbursement PDF').click();
  expect((await download).suggestedFilename()).toContain('-claim.pdf');
  await page.goto('/');
  await page.getByText('Annual spending', { exact: true }).click();
  await page.getByLabel('Calendar year').fill('2026');
  await page.getByText('Calculate by base currency').click();
  await expect(page.getByText(/JAPAN · SGD/)).toContainText('15.00');
  await bobCtx.close();
});
test('free cover, theme, batch OCR and duplicate warning', async ({ page, browser }) => {
  test.setTimeout(100000);
  const { tripUrl, bobCtx } = await tripWithTwo(page, browser);
  await page.goto('/account');
  await page.getByText('Theme, mascot & app icon').click();
  await page.getByRole('button', { name: 'Sailor' }).click();
  await page.goto(tripUrl);
  await expect(page.locator('html')).toHaveAttribute('data-chick', 'lagoon');
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', /lagoon.webmanifest/);
  await page.getByText('Cover photo & Splitwise import').click();
  await page.getByRole('button', { name: 'lagoon cover' }).click();
  await expect(page.getByAltText('Trip cover', { exact: true })).toBeVisible();
  await page.getByText(/Scan multiple receipts/).click();
  const image = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 900;
    canvas.height = 460;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, 900, 460);
    ctx.fillStyle = 'black';
    ctx.font = '44px Arial';
    ['Sunset Cafe', '2026-12-23', 'Dinner 30.00', 'Tea 10.00', 'TOTAL SGD 40.00'].forEach((s, i) =>
      ctx.fillText(s, 50, 70 + i * 75),
    );
    return canvas.toDataURL().split(',')[1]!;
  });
  await page
    .getByLabel(/Receipt images/)
    .setInputFiles([1, 2].map((i) => ({ name: i + '.png', mimeType: 'image/png', buffer: Buffer.from(image, 'base64') })));
  await expect(page.getByLabel('Merchant or description')).toHaveCount(2, { timeout: 70000 });
  await expect(page.getByText(/Possible duplicate ·/)).toBeVisible();
  await expect(page.getByTestId('trip-total')).toContainText('0.00');
  await bobCtx.close();
});
test('voice fills a draft for review and weekly repeats stay on device', async ({ page, browser }) => {
  const { bobCtx } = await tripWithTwo(page, browser);
  await page.addInitScript(() => {
    Object.defineProperty(window, 'SpeechRecognition', {
      configurable: true,
      value: class {
        onresult!: (e: unknown) => void;
        onend!: () => void;
        start() {
          this.onresult({ results: [[{ transcript: 'Alice paid 18 SGD for dinner.' }]] });
          this.onend();
        }
        abort() {}
      },
    });
  });
  await page.reload();
  await page.getByRole('link', { name: /Add expense/ }).click();
  await page.getByText(/Quick entry, templates/).click();
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Dictate expense' }).click();
  await expect(page.getByLabel('Describe an equal split')).toHaveValue('Alice paid 18 SGD for dinner');
  await page.getByText('Fill expense for review').click();
  await expect(page.getByLabel('Amount', { exact: true })).toHaveValue('18');
  const date = await page.getByLabel('Date', { exact: true }).inputValue();
  const through = new Date(Date.parse(date) + 14 * 86400000).toISOString().slice(0, 10);
  await page.getByLabel('Repeat interval').selectOption('weekly');
  await page.getByLabel('Repeat through').fill(through);
  await expect(page.getByText(/Weekly through/)).toBeVisible();
  await page.getByRole('button', { name: /^Save ·/ }).click();
  await expect(page.getByText('2 queued or scheduled · on this device')).toBeVisible();
  await expect(page.getByTestId('trip-total')).toContainText('18.00');
  await bobCtx.close();
});
