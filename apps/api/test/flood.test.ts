import { beforeEach, describe, expect, it } from 'vitest';
import { client, registered, resetDb, TEST_DB_URL, testApp } from './helpers.ts';

describe.skipIf(!TEST_DB_URL)('new-trip flood guard', () => {
  beforeEach(resetDb);

  it('the 6th trip within 10 minutes flags the account and pauses new trips for a day', async () => {
    const { app } = await testApp();
    const admin = client(app, '198.51.100.210');
    await admin.post('/auth/register', { username: 'admin', password: 'correct horse battery', displayName: 'Admin', adminSetupCode: 'correct-admin-code-123' });
    const spam = await registered(app, 'spammer');
    const other = await registered(app, 'normal', '198.51.100.85');
    for (let i = 0; i < 5; i++) expect((await spam.c.post('/trips', { name: `T${i}`, baseCurrency: 'SGD' })).status).toBe(201);
    const sixth = await spam.c.post('/trips', { name: 'T5', baseCurrency: 'SGD' });
    expect(sixth.status).toBe(429);
    expect(sixth.body.error.code).toBe('TRIPS_PAUSED');
    expect(sixth.body.error.message).toContain('@mashpotatas');
    const until = new Date(sixth.body.error.details.until).getTime();
    expect(until - Date.now()).toBeGreaterThan(23.9 * 3600_000);
    expect((await spam.c.post('/trips', { name: 'T6', baseCurrency: 'SGD' })).status).toBe(429); // still paused

    // Only new trips are paused; everything else works, and other people are unaffected.
    const mine = (await spam.c.get('/trips')).body.trips;
    expect(mine).toHaveLength(5);
    expect((await spam.c.patch(`/trips/${mine[0].id}`, { name: 'Renamed', version: mine[0].version })).status).toBe(200);
    expect((await other.c.post('/trips', { name: 'Mine', baseCurrency: 'SGD' })).status).toBe(201);

    // Admin sees the flag and can lift it; counting restarts from then.
    const row = (await admin.get('/admin/users')).body.users.find((u: { username: string }) => u.username === 'spammer');
    expect(row.tripsBlockedUntil).not.toBeNull();
    expect(row.tripsBlockedReason).toMatch(/after 5 in 10 minutes/);
    expect((await spam.c.post(`/admin/users/${spam.user.id}/unblock-trips`)).status).toBe(404); // admin only
    expect((await admin.post(`/admin/users/${spam.user.id}/unblock-trips`)).status).toBe(200);
    expect((await admin.get('/admin/users')).body.users.find((u: { username: string }) => u.username === 'spammer').tripsBlockedUntil).toBeNull();
    expect((await spam.c.post('/trips', { name: 'Back', baseCurrency: 'SGD' })).status).toBe(201);
  });

  it('a burst of parallel requests can’t slip past the count', async () => {
    const { app } = await testApp();
    const spam = await registered(app, 'racer');
    const results = await Promise.all(Array.from({ length: 15 }, (_, i) => spam.c.post('/trips', { name: `R${i}`, baseCurrency: 'SGD' })));
    expect(results.filter((r) => r.status === 201)).toHaveLength(5);
    expect(results.filter((r) => r.status === 429)).toHaveLength(10);
  });

  it('20 in a day also counts, and the admin is exempt', async () => {
    const { app, db } = await testApp();
    const { sql } = await import('drizzle-orm');
    const u = await registered(app, 'busy');
    for (let i = 0; i < 20; i++) {
      expect((await u.c.post('/trips', { name: `D${i}`, baseCurrency: 'SGD' })).status).toBe(201);
      // Spread over the day, so only the 24-hour rule can fire.
      await db.execute(sql`update trips set created_at = now() - interval '1 hour' where created_by = ${u.user.id}`);
    }
    const res = await u.c.post('/trips', { name: 'D20', baseCurrency: 'SGD' });
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe('TRIPS_PAUSED');

    const admin = client(app, '198.51.100.211');
    await admin.post('/auth/register', { username: 'admin', password: 'correct horse battery', displayName: 'Admin', adminSetupCode: 'correct-admin-code-123' });
    for (let i = 0; i < 8; i++) expect((await admin.post('/trips', { name: `A${i}`, baseCurrency: 'SGD' })).status).toBe(201);
  });
});
