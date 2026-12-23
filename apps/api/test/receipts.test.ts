import { beforeEach, describe, expect, it } from 'vitest';
import { client, registered, resetDb, TEST_DB_URL, testApp } from './helpers.ts';

const jpeg = (size: number) => {
  const b = new Uint8Array(size);
  b.set([0xff, 0xd8, 0xff, 0xe0]);
  return { bytes: b, type: 'image/jpeg' };
};

describe.skipIf(!TEST_DB_URL)('free and extra receipt storage', () => {
  beforeEach(resetDb);

  it('supporters attach, replace and remove; members view; others can’t', async () => {
    const { app } = await testApp();
    const admin = client(app, '198.51.100.220');
    await admin.post('/auth/register', { username: 'admin', password: 'correct horse battery', displayName: 'Admin', adminSetupCode: 'correct-admin-code-123' });
    const alice = await registered(app, 'alice');
    const bob = await registered(app, 'bob', '198.51.100.91');
    const eve = await registered(app, 'eve', '198.51.100.92');
    const trip = (await alice.c.post('/trips', { name: 'Receipts', baseCurrency: 'SGD' })).body;
    const { token } = (await alice.c.post(`/trips/${trip.id}/invitations`, {})).body;
    await bob.c.post(`/invites/${token}/join`);
    const e = (
      await alice.c.post(`/trips/${trip.id}/expenses`, {
        clientId: crypto.randomUUID(),
        description: 'Dinner',
        expenseDate: '2027-03-02',
        currency: 'SGD',
        amount: '30',
        payers: [{ userId: alice.user.id, amount: '30' }],
        split: { type: 'equal', participants: [alice.user.id, bob.user.id] },
      })
    ).body;
    expect(e.receiptVersion).toBeNull();
    const url = `/expenses/${e.id}/receipt`;

    const up = await alice.c.call('PUT', url, undefined, jpeg(150 * 1024));
    expect(up.status).toBe(200);
    expect(up.body.receiptVersion).toBe(1);
    expect((await alice.c.call('PUT', url+'/2', undefined, jpeg(2000))).status).toBe(403);
    await admin.post('/admin/users/'+alice.user.id+'/supporter', { action:'month' });
    expect((await alice.c.call('PUT', url+'/2', undefined, jpeg(2000))).status).toBe(200);
    expect((await alice.c.call('PUT', url+'/2', undefined, jpeg(2000))).status).toBe(409);
    expect((await alice.c.call('PUT', url+'/6', undefined, jpeg(2000))).status).toBe(404);
    expect((await bob.c.get(url+'/2')).status).toBe(200);
    expect((await eve.c.get(url+'/2')).status).toBe(404);
    expect((await bob.c.call('DELETE',url+'/2')).status).toBe(403);
    // Bob (member, didn't add it) can view but not change it.
    const img = await bob.c.get(`${url}?v=1`);
    expect(img.status).toBe(200);
    expect(img.headers.get('content-type')).toBe('image/jpeg');
    expect((img.body as Uint8Array).length).toBe(150 * 1024);
    expect((await bob.c.call('PUT', url, undefined, jpeg(1000))).status).toBe(403);
    // Outsiders can't see it; the admin can.
    expect((await eve.c.get(url)).status).toBe(404);
    expect((await admin.get(url)).status).toBe(200);
    // The trip's list shows the new version (and its version tag changed).
    expect((await alice.c.get(`/trips/${trip.id}/expenses`)).body.expenses[0].receiptVersion).toBe(1);

    // Size and type checks.
    expect((await alice.c.call('PUT', url, undefined, jpeg(301 * 1024))).status).toBe(413);
    expect((await alice.c.call('PUT', url, undefined, { bytes: new Uint8Array([1, 2, 3, 4]), type: 'image/png' })).status).toBe(415);

    // Replace, then remove.
    expect((await alice.c.call('PUT', url, undefined, jpeg(1000))).body.receiptVersion).toBe(2);
    const removed = await alice.c.call('DELETE', url);
    expect(removed.body.receiptVersion).toBeNull();
    expect((await alice.c.get(url)).status).toBe(404);

    // Admin hard delete takes receipts with it.
    await alice.c.call('PUT', url, undefined, jpeg(1000));
    expect((await admin.call('DELETE', `/admin/trips/${trip.id}`, { confirmName: 'Receipts' })).status).toBe(200);
  });
});
