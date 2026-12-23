import { verifyReceiptReader } from '../src/routes/scans.ts';
import { schema } from '@chickaa/db';
import { beforeEach, afterEach, describe, it, expect, vi } from 'vitest';
import { registered, testApp, resetDb, client, TEST_DB_URL } from './helpers.ts';
describe.skipIf(!TEST_DB_URL)('DeepSeek scan credits', () => {
  beforeEach(resetDb);
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });
  it('checks the synthetic receipt just once on concurrent startup', async () => {
    const { app, db } = await testApp();
    await db.delete(schema.scanCheck);
    vi.stubEnv('DEEPSEEK_API_KEY', 'test-only');
    const json = {
      description: 'Sunrise',
      amount: '8.50',
      currency: 'SGD',
      category: 'food',
      lines: [
        { name: 'Tea', amount: '2.50' },
        { name: 'Sandwich', amount: '6.00' },
      ],
      fees: ['', '', '', ''],
      charges: [],
    };
    const ai = vi.fn(async () => Response.json({ choices: [{ message: { content: JSON.stringify(json) } }] }));
    vi.stubGlobal('fetch', ai);
    await Promise.all([verifyReceiptReader(db), verifyReceiptReader(db)]);
    expect(ai).toHaveBeenCalledTimes(1);
    expect((await client(app).get('/scans/availability')).body.check).toBe('passed');
  });
  it('requires opt-in, caps concurrent sharing, refunds bad responses and deduplicates purchases', async () => {
    const { app } = await testApp(),
      admin = client(app, '198.51.100.220');
    await admin.post('/auth/register', {
      username: 'admin',
      password: 'correct horse battery',
      displayName: 'Admin',
      adminSetupCode: 'correct-admin-code-123',
    });
    const a = await registered(app, 'alice'),
      b = await registered(app, 'bob', '198.51.100.91');
    const trip = (await a.c.post('/trips', { name: 'Test', baseCurrency: 'SGD' })).body;
    const { token } = (await a.c.post('/trips/' + trip.id + '/invitations', {})).body;
    await b.c.post('/invites/' + token + '/join');
    const path = '/scans/trip/' + trip.id;
    await admin.post('/admin/users/' + a.user.id + '/supporter', { action: 'lifetime' });
    vi.stubEnv('DEEPSEEK_API_KEY', '');
    expect((await a.c.get('/scans/availability')).body.enabled).toBe(false);
    vi.stubEnv('DEEPSEEK_API_KEY', 'test-only');
    expect((await a.c.get('/scans')).body.balance).toBe(20);
    const json = {
      description: 'Dinner',
      amount: '22.30',
      currency: 'SGD',
      category: 'food',
      lines: [{ name: 'Tea', amount: '1.20' }],
      fees: ['', '', '', ''],
      charges: [],
    };
    const ai = vi.fn(async () => Response.json({ choices: [{ message: { content: JSON.stringify(json) } }] }));
    vi.stubGlobal('fetch', ai);
    const send = (id = crypto.randomUUID(), consent = 'deepseek') =>
      b.c.call(
        'POST',
        path,
        undefined,
        { type: 'image/jpeg', bytes: new Uint8Array([255, 216, 255, 224]) },
        { 'X-Scan-Consent': consent, 'X-Scan-ID': id, 'X-Scan-Source': 'shared' },
      );
    expect((await send()).status).toBe(403);
    expect((await a.c.call('PUT', path, { allowance: 1 })).status).toBe(200);
    expect((await b.c.call('PUT', path, { allowance: 10 })).status).toBe(403);
    expect((await send(undefined, 'no')).status).toBe(403);
    expect(ai).not.toHaveBeenCalled();
    ai.mockResolvedValueOnce(Response.json({ choices: [] }));
    const same = crypto.randomUUID();
    expect((await send(same)).status).toBe(503);
    expect((await send(same)).status).toBe(409);
    expect((await a.c.get('/scans')).body.balance).toBe(20);
    expect((await b.c.get(path)).body.shared).toBe(1);
    const both = await Promise.all([send(), send()]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 403]);
    expect(both.find((r) => r.status === 200)?.body).toEqual(json);
    expect((await a.c.get('/scans')).body.balance).toBe(19);
    const grant = '/scans/grant/' + a.user.id,
      pack = { reference: 'testpayment' };
    expect((await b.c.post(grant, pack)).status).toBe(404);
    expect((await admin.post(grant, pack)).body.balance).toBe(69);
    expect((await admin.post(grant, pack)).status).toBe(409);
    expect(ai).toHaveBeenCalledTimes(2);
  });
});
