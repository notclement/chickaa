import { Hono } from 'hono';
import { schema } from '@chickaa/db';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { currentUser, requireAuth } from '../auth/session.ts';
import { body, forbidden, HttpError } from '../lib/http.ts';
import type { Env } from '../lib/types.ts';
import { rateLimit } from '../lib/rateLimit.ts';
const { backups: b } = schema;
const key = z.string().regex(/^(style|language|(travel|plan|templates)\.[0-9a-f-]{36})$/);
const snapshot = z.object({ user: z.uuid(), revision: z.uuid().nullable(), data: z.record(key, z.string().max(200000)) });
const text = z.string(),
  fields = z.record(z.string(), text);
const shapes: Record<string, z.ZodType> = {
  plan: z.object({
    goal: text,
    saved: text,
    country: text,
    items: z.array(z.object({ name: text, done: z.boolean() })),
    rates: fields,
  }),
  travel: z.object({
    limit: text.optional(),
    cash: z.array(z.object({ currency: text, date: text, amount: text.regex(/^-?\d+$/) })),
  }),
  templates: z.array(
    z.object({
      description: text,
      amount: text,
      currency: text,
      date: text,
      notes: text,
      payer: text,
      category: text,
      payerAmounts: fields,
      included: z.record(text, z.boolean()),
      exact: fields,
      percents: fields,
      shares: z.record(text, z.number()),
      splitType: text,
      manualRate: text,
      rateMode: text,
    }),
  ),
  style: z.enum(['classic', 'lagoon', 'berry', 'sunset']),
  language: z.enum(['en', 'zh']),
};
export const cloud = new Hono<Env>();
cloud.use('*', requireAuth);
cloud.get('/', async (c) => {
  const user = currentUser(c).id;
  const [row] = await c.var.db.select().from(b).where(eq(b.userId, user));
  c.header('Cache-Control', 'private, no-store');
  return c.json({ user, revision: row?.revision ?? null, data: row?.data ?? {} });
});
cloud.put('/', async (c) => {
  const me = currentUser(c);
  if (!me.supporter.active) throw forbidden('Cloud backup requires Supporter.');
  const input = await body(c, snapshot);
  if (input.user !== me.id) throw forbidden();
  await rateLimit(c.var.db, 'backup:' + me.id, 120, 3600);
  for (const [name, value] of Object.entries(input.data)) {
    const kind = name.split('.')[0]!;
    try {
      shapes[kind]!.parse(name.includes('.') ? JSON.parse(value) : value);
    } catch {
      throw new HttpError(400, 'VALIDATION', 'Check local settings before backing up.');
    }
  }
  const update = { revision: crypto.randomUUID(), data: input.data };
  const result = input.revision
    ? await c.var.db
        .update(b)
        .set(update)
        .where(and(eq(b.userId, me.id), eq(b.revision, input.revision)))
        .returning({ revision: b.revision })
    : await c.var.db
        .insert(b)
        .values({ ...update, userId: me.id })
        .onConflictDoNothing()
        .returning({ revision: b.revision });
  if (!result.length) throw new HttpError(409, 'CONFLICT', 'Cloud settings changed. Review before replacing.');
  return c.json({ revision: update.revision });
});
cloud.delete('/', async (c) => {
  const me = currentUser(c);
  const { revision, user } = await body(c, z.object({ revision: z.uuid(), user: z.uuid() }));
  if (user !== me.id) throw forbidden();
  const deleted = await c.var.db
    .delete(b)
    .where(and(eq(b.userId, user), eq(b.revision, revision)))
    .returning({ id: b.userId });
  if (!deleted.length) throw new HttpError(409, 'CONFLICT', 'Cloud settings changed. Refresh and try again.');
  return c.json({ ok: true });
});
