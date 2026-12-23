import { beforeEach, describe, expect, it } from 'vitest';
import { client, registered, resetDb, TEST_DB_URL, testApp } from './helpers.ts';
describe.skipIf(!TEST_DB_URL)('Personal settings and sponsorship', () => {
  beforeEach(resetDb);
  it('prevents stale and cross-account writes; sponsored members get storage only', async () => {
    const { app } = await testApp(),
      admin = client(app, '198.51.100.220');
    await admin.post('/auth/register', {
      username: 'admin',
      password: 'correct horse battery',
      displayName: 'Admin',
      adminSetupCode: 'correct-admin-code-123',
    });
    const a = await registered(app, 'anna'),
      b = await registered(app, 'ben', '198.51.100.91');
    const data = { user: a.user.id, revision: null, data: { style: 'berry' } };
    expect((await a.c.call('PUT', '/cloud', data)).status).toBe(403);
    await admin.post('/admin/users/' + a.user.id + '/supporter', { action: 'month' });
    const saved = await a.c.call('PUT', '/cloud', data);
    expect(saved.status).toBe(200);
    expect((await a.c.get('/cloud')).body.data).toEqual(data.data);
    expect((await b.c.get('/cloud')).body.data).toEqual({});
    expect((await a.c.call('PUT', '/cloud', data)).status).toBe(409);
    expect((await a.c.call('PUT', '/cloud', { ...data, user: b.user.id })).status).toBe(403);
    expect((await a.c.call('PUT', '/cloud', { ...data, data: { session: 'bad' } })).status).toBe(400);
    const trip = (await a.c.post('/trips', { name: 'Sponsored', baseCurrency: 'SGD' })).body;
    const { token } = (await a.c.post('/trips/' + trip.id + '/invitations', {})).body;
    await b.c.post('/invites/' + token + '/join');
    expect((await b.c.get('/trips/' + trip.id)).body.sponsored).toBe(true);
    const e = (
      await b.c.post('/trips/' + trip.id + '/expenses', {
        clientId: crypto.randomUUID(),
        description: 'Dinner',
        expenseDate: '2026-03-02',
        currency: 'SGD',
        amount: '20',
        payers: [{ userId: b.user.id, amount: '20' }],
        split: { type: 'equal', participants: [a.user.id, b.user.id] },
      })
    ).body;
    const url = '/expenses/' + e.id + '/receipt',
      jpeg = { bytes: new Uint8Array([255, 216, 255, 224, ...new Array(40).fill(0)]), type: 'image/jpeg' };
    expect((await b.c.call('PUT', url, undefined, jpeg)).status).toBe(200);
    expect((await b.c.call('PUT', url + '/2', undefined, jpeg)).status).toBe(200);
    const third = await registered(app, 'carol', '198.51.100.122');
    const path = '/trips/' + trip.id;
    expect((await third.c.get(path + '/archive')).status).toBe(404);
    const invitation = (await a.c.post(path + '/invitations', {})).body;
    await third.c.post('/invites/' + invitation.token + '/join');
    await a.c.post(path + '/complete');
    const transfer = (await a.c.get(path + '/settlement')).body.transfers[0];
    const proof = '/settlements/' + transfer.id + '/proof';
    expect((await a.c.call('PUT', proof, undefined, jpeg)).status).toBe(200);
    for (const party of [a, b]) expect((await party.c.get(path + '/archive')).body.proofs).toEqual([transfer.id]);
    const archive = (await third.c.get(path + '/archive')).body;
    expect(archive.proofs).toEqual([]);
    expect(archive.pages).toEqual([{ id: e.id, page: 2 }]);
    expect(archive.history.transfers).toHaveLength(1);
    expect((await third.c.get(proof)).status).toBe(403);
    await a.c.post(path + '/reopen');
    await admin.post('/admin/users/' + a.user.id + '/supporter', { action: 'remove' });
    expect((await b.c.call('PUT', url + '/3', undefined, jpeg)).status).toBe(403);
    expect((await b.c.get(url + '/2')).status).toBe(200);
    expect((await a.c.call('DELETE', '/cloud', { user: a.user.id, revision: saved.body.revision })).status).toBe(200);
  });
});

import { processRepeats } from '../src/routes/expenses.ts';
const fakeFx = {
  name: 'offline',
  async getRate() {
    throw Error('No FX expected');
  },
};
describe.skipIf(!TEST_DB_URL)('Cloud repeats', () => {
  beforeEach(resetDb);
  it('creates one ledger entry per date even with two workers and supports cancellation', async () => {
    const { app, db } = await testApp(),
      admin = client(app, '198.51.100.220');
    await admin.post('/auth/register', {
      username: 'admin',
      password: 'correct horse battery',
      displayName: 'Admin',
      adminSetupCode: 'correct-admin-code-123',
    });
    const a = await registered(app, 'anna');
    const trip = (await a.c.post('/trips', { name: 'Repeat', baseCurrency: 'SGD' })).body;
    const path = '/trips/' + trip.id;
    const req = {
      clientId: crypto.randomUUID(),
      description: 'Rent',
      expenseDate: '2026-03-02',
      currency: 'SGD',
      amount: '20',
      payers: [{ userId: a.user.id, amount: '20' }],
      split: { type: 'equal', participants: [a.user.id] },
    };
    const send = () => a.c.call('POST', path + '/expenses', req, undefined, { 'X-Cloud-Dates': '2026-03-03,2026-03-04' });
    expect((await send()).status).toBe(403);
    await admin.post('/admin/users/' + a.user.id + '/supporter', { action: 'month' });
    expect((await send()).status).toBe(201);
    expect((await send()).status).toBe(200);
    await Promise.all([processRepeats(db, fakeFx, '2026-03-03'), processRepeats(db, fakeFx, '2026-03-03')]);
    expect((await a.c.get(path + '/expenses')).body.expenses.length).toBe(2);
    const remaining = (await a.c.get(path + '/repeats')).body;
    expect(remaining[0]).toMatchObject({ due: '2026-03-04', left: 1 });
    expect((await a.c.call('DELETE', path + '/repeats/' + remaining[0].id)).status).toBe(200);
    await processRepeats(db, fakeFx, '2026-03-04');
    expect((await a.c.get(path + '/expenses')).body.expenses.length).toBe(2);
  });
});
