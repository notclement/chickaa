import { schema, type Db } from '@chickaa/db';
import { and, eq, gt, isNull, ne } from 'drizzle-orm';
import { Hono } from 'hono';
import * as webpush from 'web-push';
import { z } from 'zod';
import { currentUser, requireAuth } from '../auth/session.ts';
import { body, forbidden } from '../lib/http.ts';
import type { Env } from '../lib/types.ts';
const { pushKeys, pushDevices: devices, tripMembers: m, sessions: s } = schema;
const subscription = z.object({
  endpoint: z
    .string()
    .url()
    .max(3000)
    .refine((raw) => {
      const u = new URL(raw);
      return (
        u.protocol === 'https:' &&
        !u.port &&
        !u.username &&
        !u.password &&
        /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)$/.test(
          u.hostname,
        )
      );
    }),
  keys: z.object({ auth: z.string().regex(/^[\w-]{20,30}$/), p256dh: z.string().regex(/^[\w-]{80,100}$/) }),
});
async function keys(db: Db) {
  const [existing] = await db.select().from(pushKeys).limit(1);
  if (existing) return existing;
  await db
    .insert(pushKeys)
    .values({ id: 1, ...webpush.generateVAPIDKeys() })
    .onConflictDoNothing();
  return (await db.select().from(pushKeys).limit(1))[0]!;
}
export const options = new Hono<Env>();
options.use('*', requireAuth);
options.get('/push', async (c) => c.json({ key: (await keys(c.var.db)).publicKey }));
options.post('/push', async (c) => {
  const { endpoint, keys } = await body(c, subscription),
    userId = currentUser(c).id,
    sessionId = c.var.sessionId;
  if (!sessionId) throw forbidden();
  await c.var.db
    .insert(devices)
    .values({ endpoint, keys, userId, sessionId })
    .onConflictDoUpdate({ target: devices.endpoint, set: { userId, sessionId, keys }, setWhere: eq(devices.userId, userId) });
  return c.json({ ok: true });
});
options.delete('/push', async (c) => {
  await c.var.db.delete(devices).where(eq(devices.sessionId, c.var.sessionId!));
  return c.json({ ok: true });
});
export async function notifyMembers(db: Db, tripId: string, actor: string) {
  const rows = await db
    .select({ endpoint: devices.endpoint, keys: devices.keys })
    .from(devices)
    .innerJoin(m, eq(m.userId, devices.userId))
    .innerJoin(s, eq(s.id, devices.sessionId))
    .where(and(eq(m.tripId, tripId), ne(m.userId, actor), isNull(m.leftAt), isNull(s.revokedAt), gt(s.expiresAt, new Date())));
  if (!rows.length) return;
  const { privateKey, publicKey } = await keys(db);
  await Promise.allSettled(
    rows.map(async (row) => {
      try {
        await webpush.sendNotification(row, JSON.stringify({ tripId }), {
          TTL: 1800,
          timeout: 5000,
          vapidDetails: { subject: 'https://chickaa.com', privateKey, publicKey },
        });
      } catch (e) {
        if ([404, 410].includes((e as { statusCode: number }).statusCode))
          await db.delete(devices).where(eq(devices.endpoint, row.endpoint));
      }
    }),
  );
}
