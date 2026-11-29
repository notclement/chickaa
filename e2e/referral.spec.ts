import { expect, test } from '@playwright/test';
import { register, uid } from './helpers.ts';

test('invite a friend: both people get a month as Supporter', async ({ page, browser }) => {
  await page.goto('/register');
  await expect(page.getByTestId('referral-banner')).toHaveCount(0);
  await register(page, 'Alice', `alice_${uid()}`);
  await page.goto('/account');
  await expect(page.getByTestId('supporter-badge')).toHaveCount(0);
  await page.getByRole('link', { name: /Invite a friend/ }).click();
  await expect(page.getByRole('heading', { name: 'Invite a friend' })).toBeVisible();
  await expect(page.getByTestId('referral-count')).toHaveText('0');
  const link = (await page.getByTestId('referral-url').textContent())!;
  expect(link).toMatch(/\/r\/[A-Z2-9]{8}$/);

  const bobCtx = await browser.newContext();
  const bob = await bobCtx.newPage();
  await bob.goto(new URL(link).pathname);
  await expect(bob).toHaveURL(/\/register$/);
  await expect(bob.getByTestId('referral-banner')).toBeVisible();
  await register(bob, 'Bob', `bob_${uid()}`);
  await bob.goto('/account');
  await expect(bob.getByTestId('supporter-badge')).toHaveCount(0); // nothing yet: no expense

  // Bob joins Alice's trip and adds his first expense there (quick API calls from each phone).
  const call = (p: typeof page, method: string, path: string, body?: unknown) =>
    p.evaluate(
      async ({ method, path, body }) => {
        const res = await fetch(`/api/v1${path}`, {
          method,
          headers: { 'content-type': 'application/json', 'x-requested-with': 'chickaa' },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
        return res.json();
      },
      { method, path, body },
    );
  const trip = await call(page, 'POST', '/trips', { name: 'Kopi run', baseCurrency: 'SGD' });
  const { token } = await call(page, 'POST', `/trips/${trip.id}/invitations`, {});
  await call(bob, 'POST', `/invites/${token}/join`, {});
  const bobMe = (await call(bob, 'GET', '/auth/me')).user;
  const aliceMe = (await call(page, 'GET', '/auth/me')).user;
  await call(bob, 'POST', `/trips/${trip.id}/expenses`, {
    clientId: crypto.randomUUID(),
    description: 'Kopi',
    expenseDate: '2027-03-02',
    currency: 'SGD',
    amount: '4',
    payers: [{ userId: bobMe.id, amount: '4' }],
    split: { type: 'equal', participants: [bobMe.id, aliceMe.id] },
  });
  await bob.goto('/account');
  await bob.reload();
  await expect(bob.getByTestId('supporter-badge')).toContainText('Supporter');
  await bobCtx.close();

  await page.goto('/invite-friend');
  await expect(page.getByTestId('referral-count')).toHaveText('1');
  await expect(page.getByTestId('referral-months')).toHaveText('1');
  await page.goto('/account');
  await page.reload();
  await expect(page.getByTestId('supporter-badge')).toContainText('Supporter');
});
