import type { TripBoard } from '@chickaa/contracts';
import { parseAmount, isCurrencyCode, CURRENCY_CODES } from '@chickaa/core';
import { schema, type Db } from '@chickaa/db';
import { and, desc, isNull, eq } from 'drizzle-orm';
import { Hono } from 'hono';
import { z } from 'zod';
import { currentUser, requireAuth } from '../auth/session.ts';
import { body, forbidden, HttpError, uuidParam } from '../lib/http.ts';
import type { Env } from '../lib/types.ts';
import { sniffImage } from './avatars.ts';
import { membership } from './trips.ts';

const { trips } = schema;
const money = z.string().regex(/^\d{1,12}([.,]\d{1,3})?$/);
const title = z.string().trim().min(1).max(80);
const action = z.discriminatedUnion('op', [
  z.object({
    op: z.literal('plan'),
    id: z.uuid().optional(),
    date: z.iso.date(),
    title,
    estimate: money,
    expense: z.uuid().optional(),
    country: z.string().trim().max(60),
  }),
  z.object({ op: z.literal('unplan'), id: z.uuid() }),
  z.object({ op: z.literal('guest'), name: z.string().trim().min(1).max(32) }),
  z.object({ op: z.literal('group'), title, members: z.array(z.uuid()).min(1).max(100) }),
  z.object({ op: z.literal('ungroup'), id: z.uuid() }),
  z.object({ op: z.literal('pair'), partner: z.uuid().nullable() }),
  z.object({ op: z.literal('wallet'), amount: money, note: title, spend: z.boolean() }),
  z.object({ op: z.literal('flag'), expense: z.uuid(), author: z.uuid().optional(), note: z.string().trim().max(160) }),
  z.object({
    op: z.literal('share'),
    title,
    currency: z.enum(CURRENCY_CODES),
    fees: z.array(z.union([money, z.literal('')])).length(4),
    rows: z
      .array(z.object({ name: title, amount: money, quantity: z.string().regex(/^[1-9]\d{0,3}$/), discount: z.boolean() }))
      .min(1)
      .max(100),
  }),
  z.object({ op: z.literal('claim'), id: z.uuid(), index: z.number().int().nonnegative(), on: z.boolean() }),
  z.object({ op: z.literal('close'), id: z.uuid() }),
]);
export const boardRoutes = new Hono<Env>();
boardRoutes.get('/:id/activity', requireAuth, async (c) => {
  const id = uuidParam(c, 'id');
  await membership(c.var.db, id, currentUser(c).id);
  const { expenseRevisions: r, expenses: e } = schema;
  return c.json(
    await c.var.db
      .select({ actor: r.actorUserId, action: r.action, date: r.createdAt, title: e.description })
      .from(r)
      .innerJoin(e, eq(e.id, r.expenseId))
      .where(eq(e.tripId, id))
      .orderBy(desc(r.createdAt))
      .limit(100),
  );
});
boardRoutes.on(['GET', 'PUT', 'DELETE'], '/:id/cover', requireAuth, async (c) => {
  const id = uuidParam(c, 'id'),
    me = currentUser(c),
    db = c.var.db,
    cover = schema.tripCovers;
  const { role, trip } = await membership(db, id, me.id);
  if (c.req.method === 'GET') {
    const [row] = await db.select().from(cover).where(eq(cover.tripId, id));
    if (!row) throw new HttpError(404, 'NOT_FOUND', 'No cover');
    return c.body(new Uint8Array(row.image), 200, { 'Content-Type': row.mime });
  }
  if (role !== 'owner' || trip.status !== 'active') throw forbidden();
  if (c.req.method === 'DELETE') {
    await db.delete(cover).where(eq(cover.tripId, id));
    return c.json({ ok: true });
  }
  const image = Buffer.from(await c.req.arrayBuffer()),
    mime = sniffImage(image),
    version = crypto.randomUUID();
  if (!mime || image.length > 300 * 1024) throw new HttpError(400, 'VALIDATION', 'Use a JPEG or WebP up to 300 KB.');
  await db
    .insert(cover)
    .values({ tripId: id, image, mime, version })
    .onConflictDoUpdate({ target: cover.tripId, set: { image, mime, version } });
  return c.json({ version });
});
boardRoutes.use('/:id/board', requireAuth);
boardRoutes.get('/:id/board', async (c) => {
  const { trip } = await membership(c.var.db, uuidParam(c, 'id'), currentUser(c).id);
  return c.json(trip.board as TripBoard);
});
boardRoutes.post('/:id/board', async (c) => {
  const me = currentUser(c),
    id = uuidParam(c, 'id'),
    a = await body(c, action);
  const result = await c.var.db.transaction(async (tx) => {
    const db = tx as unknown as Db;
    await membership(db, id, me.id);
    await tx.select({ id: trips.id }).from(trips).where(eq(trips.id, id)).for('update');
    const { trip, role } = await membership(db, id, me.id);
    if (trip.status !== 'active') throw forbidden('Reopen this trip to make changes.');
    const b = trip.board as TripBoard;
    const conflict = (msg: string) => new HttpError(409, 'CONFLICT', msg);
    const owner = () => {
      if (role !== 'owner') throw forbidden('Only the owner can do this.');
    };

    const { tripMembers, users, expenses } = schema;
    const ids = (
      await tx
        .select({ id: tripMembers.userId })
        .from(tripMembers)
        .where(and(eq(tripMembers.tripId, id), isNull(tripMembers.leftAt)))
    ).map((m) => m.id);
    switch (a.op) {
      case 'plan': {
        if (a.id) {
          const old = b.itinerary?.find((i) => i.id === a.id);
          if (!old) throw conflict('This activity has changed. Reload the trip.');
          if (old.author !== me.id) owner();
          b.itinerary = b.itinerary?.filter((i) => i.id !== a.id);
        }
        if ((b.itinerary?.length ?? 0) >= 150 || !isCurrencyCode(trip.baseCurrency))
          throw conflict('Check itinerary limit (150).');
        let estimate = 0n;
        try {
          if (a.estimate !== '0') estimate = parseAmount(a.estimate, trip.baseCurrency);
        } catch {
          throw conflict('Check estimated cost.');
        }
        if (a.expense) {
          const [linked] = await tx
            .select({ id: expenses.id })
            .from(expenses)
            .where(and(eq(expenses.tripId, id), eq(expenses.id, a.expense), isNull(expenses.deletedAt)));
          if (!linked || b.itinerary?.some((i) => i.expense === a.expense))
            throw conflict('Use a current expense that is not yet linked.');
        }
        (b.itinerary ??= []).push({
          id: crypto.randomUUID(),
          author: me.id,
          date: a.date,
          title: a.title,
          estimate: String(estimate),
          expense: a.expense,
          country: a.country,
        });
        break;
      }
      case 'unplan': {
        if (b.itinerary?.find((i) => i.id === a.id)?.author !== me.id) owner();
        b.itinerary = b.itinerary?.filter((i) => i.id !== a.id);
        break;
      }
      case 'guest': {
        owner();
        if (ids.length >= 100 || (b.guests?.length ?? 0) >= 30) throw conflict('Guest limit reached.');
        const guest = crypto.randomUUID();
        // A reserved, non-login identity, unique to this trip.
        await tx.insert(users).values({
          id: guest,
          username: 'guest:' + guest,
          passwordHash: '!',
          recoveryCodeHash: '!',
          displayName: a.name + ' (guest)',
        });
        await tx.insert(tripMembers).values({ tripId: id, userId: guest });
        (b.guests ??= []).push(guest);
        break;
      }
      case 'group':
        if (a.members.some((p) => !ids.includes(p)) || (b.groups?.length ?? 0) >= 30)
          throw conflict('Check the group members or remove an old group.');
        (b.groups ??= []).push({ id: crypto.randomUUID(), title: a.title, members: [...new Set(a.members)] });
        break;
      case 'ungroup':
        owner();
        b.groups = b.groups?.filter((g) => g.id !== a.id);
        break;
      case 'pair':
        b.pair ??= {};
        if (!a.partner) delete b.pair[me.id];
        else {
          if (!ids.includes(a.partner) || a.partner === me.id || b.guests?.includes(a.partner)) throw forbidden();
          const [partner] = await tx.select({ disabled: users.disabledAt }).from(users).where(eq(users.id, a.partner));
          if (!partner || partner.disabled) throw forbidden('This partner is unavailable.');
          b.pair[me.id] = a.partner;
        }
        break;
      case 'wallet': {
        if (!isCurrencyCode(trip.baseCurrency)) throw forbidden();
        let n: bigint;
        try {
          n = parseAmount(a.amount, trip.baseCurrency);
        } catch {
          throw conflict('Check your amount.');
        }
        b.wallet ??= [];
        if (n <= 0n || b.wallet.length >= 500 || (a.spend && n > b.wallet.reduce((s, e) => s + BigInt(e.amount), 0n)))
          throw conflict('Check available funds and amount. Limit 500 entries.');
        b.wallet.push({ actor: me.id, amount: String(a.spend ? -n : n), note: a.note, date: new Date().toISOString() });
        break;
      }
      case 'flag': {
        const [expense] = await tx
          .select({ id: expenses.id, deletedAt: expenses.deletedAt })
          .from(expenses)
          .where(and(eq(expenses.tripId, id), eq(expenses.id, a.expense)));
        if (!expense || (expense.deletedAt && a.note)) throw forbidden();
        const author = a.author ?? me.id;
        if (author !== me.id && (role !== 'owner' || a.note)) throw forbidden();
        b.flags = (b.flags ?? []).filter((f) => f.user !== author || f.expense !== a.expense);
        if (a.note) b.flags.push({ user: me.id, expense: a.expense, note: a.note });
        break;
      }
      case 'share':
        if (b.bill) throw conflict('Finish the current shared receipt first.');
        b.bill = {
          ...a,
          creator: me.id,
          id: crypto.randomUUID(),
          revision: crypto.randomUUID(),
          rows: a.rows.map((r) => ({ ...r, people: [] })),
        };
        break;
      case 'close':
      case 'claim': {
        const bill = b.bill;
        if (!bill || bill.id !== a.id) throw conflict('This receipt has closed.');
        if (a.op === 'close') {
          if (bill.creator !== me.id && role !== 'owner') throw forbidden();
          delete b.bill;
        } else {
          const row = bill.rows[a.index];
          if (!row) throw forbidden();
          row.people = row.people.filter((p) => p !== me.id);
          if (a.on) row.people.push(me.id);
          bill.revision = crypto.randomUUID();
        }
        break;
      }
    }
    await tx.update(trips).set({ board: b }).where(eq(trips.id, id));
    return b;
  });
  return c.json(result);
});
