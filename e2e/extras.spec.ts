import { expect, test, type Browser } from '@playwright/test';
import { PASSWORD, tripWithTwo } from './helpers.ts';

/** The admin, signed in on its own phone (created on first use, otherwise logged in). */
async function adminApi(browser: Browser) {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto('/login');
  const call = (method: string, path: string, body?: unknown) =>
    page.evaluate(
      async ({ method, path, body }) => {
        const res = await fetch(`/api/v1${path}`, {
          method,
          headers: { 'content-type': 'application/json', 'x-requested-with': 'chickaa' },
          body: body === undefined ? undefined : JSON.stringify(body),
        });
        return { status: res.status, body: await res.json().catch(() => null) };
      },
      { method, path, body },
    );
  const reg = await call('POST', '/auth/register', {
    username: 'admin',
    password: PASSWORD,
    displayName: 'Admin',
    adminSetupCode: 'e2e-admin-code',
  });
  if (reg.status !== 201) await call('POST', '/auth/login', { username: 'admin', password: PASSWORD });
  return { call, close: () => ctx.close() };
}

test('Free recap and extra Supporter storage', async ({ page, browser }) => {
  const { alice, bobCtx, tripUrl } = await tripWithTwo(page, browser);
  const tripPath = new URL(tripUrl).pathname;
  await alice
    .getByRole('link', { name: /Add expense/ })
    .first()
    .click();
  await alice.getByLabel('Amount').fill('48');
  await alice.getByLabel('What was it for?').fill('Seafood dinner');
  await alice.getByRole('button', { name: /^Save/ }).click();
  await expect(alice.getByTestId('trip-total')).toBeVisible();

    await alice.getByRole('link', { name: /Trip recap/ }).click();
  await expect(alice.getByTestId('recap')).toBeVisible();

  // The admin makes Alice a Supporter.
  const admin = await adminApi(browser);
  const me = await alice.evaluate(async () => (await (await fetch('/api/v1/auth/me')).json()).user);
  expect((await admin.call('POST', `/admin/users/${me.id}/supporter`, { action: 'month' })).status).toBe(200);
  await admin.close();
  // No reload: opening the screen again picks up the new status.
  await alice.goBack();
  await alice.getByRole('link', { name: /Trip recap/ }).click();

  // Recap.
  await expect(alice.getByTestId('recap')).toBeVisible();
  await expect(alice.getByTestId('recap-spent')).toHaveText('S$48.00');
  await expect(alice.getByTestId('recap-categories')).toContainText('Food & drinks');
  await expect(alice.getByTestId('recap-facts')).toContainText('Biggest splurge: Seafood dinner');

  // Her account and the Supporter page show what she has, without the sales pitch.
  await alice.goto('/account');
  await alice.getByText('Cloud sync · Supporter').click();
  await alice.getByText('Enable cloud backup').click();
  await expect(alice.getByText('Back up now')).toBeVisible();
  await expect(alice.getByTestId('supporter-tier')).toContainText('Supporter');
  await alice.getByRole('link', { name: '💛 Your extras' }).click();
  await expect(alice.getByRole('heading', { name: 'You’re a Supporter 💛' })).toBeVisible();
  await expect(alice.getByTestId('supporter-perks')).toContainText('Your Supporter extras');
  await expect(alice.getByTestId('supporter-perks')).toContainText('five receipt photos');
  await expect(alice.getByTestId('paynow-reference')).toBeHidden(); // tucked away under “keep it for good”

  // Export: CSV download and the printable summary.
  await alice.goto(`${tripPath}/export`);
  await expect(alice.getByTestId('report')).toContainText('Seafood dinner');
  // Exercise the share path without sending anything outside the test browser.
  await alice.evaluate(() => {
    Object.defineProperty(navigator, 'canShare', { configurable: true, value: () => true });
    Object.defineProperty(navigator, 'share', {
      configurable: true,
      value: async (data: ShareData) => {
        document.body.dataset.shared = data.files?.[0]?.name;
      },
    });
  });
  await alice.getByRole('button', { name: '📄 Balances' }).click();
  await expect(alice.locator('body')).toHaveAttribute('data-shared', /-balances\.csv$/);
  // Force the download fallback on platforms with a native share sheet.
  await alice.evaluate(() => Object.defineProperty(navigator, 'canShare', { value: () => false }));
  const [download] = await Promise.all([alice.waitForEvent('download'), alice.getByRole('button', { name: '📄 Expenses' }).click()]);
  expect(download.suggestedFilename()).toMatch(/-expenses\.csv$/);
  const csv = await (await download.createReadStream())!.toArray().then((c) => Buffer.concat(c).toString('utf8'));
  expect(csv).toContain('Seafood dinner,Food & drinks,48.00,SGD');

  const [pdf] = await Promise.all([alice.waitForEvent('download'), alice.getByRole('button', { name: 'Download PDF' }).click()]);
  expect(pdf.suggestedFilename()).toMatch(/\.pdf$/);
  const bytes = Buffer.concat(await (await pdf.createReadStream())!.toArray());
  expect(bytes.subarray(0, 5).toString()).toBe('%PDF-');

  // Receipt photo: made on the phone, shrunk, uploaded, then shown.
  await alice.goto(tripPath);
  await alice.getByTestId('expense-row').first().click();
  const photo = await alice.evaluate(async () => {
    const c = document.createElement('canvas');
    c.width = 2400;
    c.height = 3200;
    const ctx = c.getContext('2d')!;
    for (let i = 0; i < 400; i++) {
      ctx.fillStyle = `hsl(${i * 37}, 60%, ${30 + (i % 50)}%)`;
      ctx.fillRect((i * 97) % 2400, (i * 53) % 3200, 300, 120);
    }
    return c.toDataURL('image/jpeg', 0.95).split(',')[1]!;
  });
  await alice
    .getByLabel('Choose a receipt photo')
    .setInputFiles({ name: 'receipt.jpg', mimeType: 'image/jpeg', buffer: Buffer.from(photo, 'base64') });
  const thumb = alice.getByTestId('receipt-thumb');
  await expect(thumb).toBeVisible();
  await expect.poll(() => thumb.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);
  await expect.poll(() => thumb.evaluate((img: HTMLImageElement) => Math.max(img.naturalWidth, img.naturalHeight))).toBeLessThanOrEqual(1400);

  await alice.getByLabel(/Add another receipt photo/).setInputFiles({name:'page.jpg',mimeType:'image/jpeg',buffer:Buffer.from(photo,'base64')});
  await expect(alice.getByAltText('Receipt page 2')).toBeVisible();
  // Bob (not a Supporter) can see the receipt.
  const bob = bobCtx.pages()[0]!;
  await bob.goto(alice.url());
  await expect(bob.getByTestId('receipt-thumb')).toBeVisible();
  await bob.goto(tripPath+'/export');
  await bob.evaluate(()=>Object.defineProperty(navigator,'canShare',{configurable:true,value:()=>false}));
  const ready=bob.waitForEvent('download',{timeout:20000});
  await bob.getByRole('button',{name:'Download trip ZIP'}).click();
  const zip=(await import('node:fs')).readFileSync(await (await ready).path()).toString('latin1');
  for(const name of ['summary.pdf','expenses.csv','balances.csv','rates.csv','settlements.json','recap.png','-1.','-2.'])expect(zip).toContain(name);
  await bobCtx.close();
});

test('Scan receipt on device and review before save', async ({ page, browser }) => {
  test.setTimeout(90000);
  const { bobCtx } = await tripWithTwo(page, browser);

  await page
    .getByRole('link', { name: /Add expense/ })
    .first()
    .click();
  const photo = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 900;
    canvas.height = 460;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, 900, 460);
    ctx.fillStyle = 'black';
    ctx.font = '44px Arial';
    ['Sunset Cafe', '2026-12-23', 'Dinner 30.00', 'Tea 10.00', 'TOTAL SGD 40.00'].forEach((s, i) => ctx.fillText(s, 50, 70 + i * 75));
    return canvas.toDataURL().split(',')[1]!;
  });
  await page.getByLabel('Choose image').setInputFiles({ name: 'receipt.png', mimeType: 'image/png', buffer: Buffer.from(photo, 'base64') });
  await expect(page.getByText('Review suggested fields')).toBeVisible({ timeout: 65000 });
  await expect(page.getByLabel('Amount', { exact: true })).toHaveValue('');
  await page.getByText('Apply selected fields').click();
  await expect(page.getByLabel('Amount', { exact: true })).toHaveValue('40.00');
  await expect(page.getByLabel('What was it for?')).toHaveValue('Sunset Cafe');
  await page.getByRole('button', { name: /Split by item/ }).click();
  await expect(page.getByLabel('Unit price')).toHaveCount(2);
  await page.getByRole('button', { name: 'Bob' }).last().click();
  await page.getByRole('button', { name: 'Apply item split' }).click();
  await page.getByRole('button', { name: /^Save/ }).click();
  await expect(page.getByTestId('trip-total')).toContainText('40.00');
  await bobCtx.close();
});
test('Free imports, templates, personal budget and group permissions',async({page,browser})=>{
 const {bob,bobCtx,tripUrl}=await tripWithTwo(page,browser);

 await page.reload();
 await page.getByText('Cover photo & Splitwise import').click();
 await page.getByLabel(/Splitwise CSV ·/).setInputFiles({name:'lunch.csv',mimeType:'text/csv',buffer:Buffer.from('Date,Description,Category,Cost,Currency,Alice,Bob\n2026-01-01,Lunch,Food,20.00,SGD,10,-10')});
 await expect(page.getByText(/Alice paid SGD 20/)).toBeVisible();
 await page.getByRole('button',{name:'Import 1 expenses'}).click();
 await expect(page.getByTestId('trip-total')).toHaveText('S$20.00');
 await page.getByText('Daily targets & personal cash').click();
 await page.getByLabel(/Personal budget/).fill('50');
 await page.getByRole('button',{name:'Save my budget'}).click();
 await expect(page.getByText(/S\$40.00 left/)).toBeVisible();
 await page.getByRole('link',{name:/Add expense/}).click();
 await page.getByText(/Quick entry, templates/).click();
 await page.getByLabel('Describe an equal split').fill('Alice paid 12 SGD for cab');
 await page.getByRole('button',{name:'Fill expense for review'}).click();
 await expect(page.getByLabel('What was it for?')).toHaveValue('cab');
 await page.getByRole('button',{name:'Save current form as template'}).click();
 await expect(page.getByRole('button',{name:'cab · SGD 12'})).toBeVisible();
 await bob.goto(tripUrl);
 await bob.getByText('Group tools & activity').click();
 await bob.getByText(/Saved groups ·/).click();
 await expect(bob.getByRole('button',{name:'Save group'})).toBeVisible();
 await bobCtx.close();
});

test('DeepSeek requires confirmation and reviews a shared scan',async({page,browser})=>{
 const {bobCtx}=await tripWithTwo(page,browser);
 let sent=0;
 await page.route('**/api/v1/scans/trip/*',async route=>{
 const r=route.request();
 if(r.method()==='GET')return route.fulfill({json:{enabled:true,balance:0,shared:1}});
 expect(r.headers()['x-scan-source']).toBe('shared');
 expect(r.headers()['x-scan-consent']).toBe('deepseek');
 expect(r.postDataBuffer()!.length).toBeLessThanOrEqual(307200);
 sent++;
 return route.fulfill({json:{description:'Cafe',amount:'12.50',currency:'SGD',category:'food',lines:[{name:'Tea',amount:'12.50'}],charges:[],fees:['','','','']}});
 });
 await page.getByRole('link',{name:/Add expense/}).first().click();
 await page.getByText(/DeepSeek ·/).click();
 const file={name:'sample.png',mimeType:'image/png',buffer:await page.screenshot()};
 page.once('dialog',dialog=>dialog.dismiss());
 await page.getByLabel('Use one shared credit').setInputFiles(file);
 expect(sent).toBe(0);
 page.once('dialog',dialog=>dialog.accept());
 await page.getByLabel('Use one shared credit').setInputFiles(file);
 await expect(page.getByText('Suggested category · food')).toBeVisible();
 expect(sent).toBe(1);
 await expect(page.getByLabel('Amount',{exact:true})).toHaveValue('');
 await page.getByText('Apply selected fields').click();
 await expect(page.getByLabel('Amount',{exact:true})).toHaveValue('12.50');
 await bobCtx.close();
});
