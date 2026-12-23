import { stripInvisible, SUPPORT_TELEGRAM, type TripBoard, type BalancesResponse, type SettlementResponse } from '@chickaa/contracts';
import {z} from 'zod';
import {body} from '../lib/http.ts';
import {sniffImage} from './avatars.ts';
import { parseAmount, isCurrencyCode,planSettlement, verifySettlement } from '@chickaa/core';
import { schema, type Db } from '@chickaa/db';
import { and, asc, eq, inArray, isNotNull, isNull, max } from 'drizzle-orm';
import { Hono } from 'hono';
import { currentUser, requireAuth } from '../auth/session.ts';
import { forbidden, HttpError, notFound, uuidParam } from '../lib/http.ts';
import type { Env } from '../lib/types.ts';
import { tripBalances } from './expenses.ts';
import { membership, viewAccess } from './trips.ts';

const { trips, settlementPlans, settlements, settlementEvents, tripMembers, users } = schema;
type TripRow = typeof trips.$inferSelect;

type SettlementRow = typeof settlements.$inferSelect;
const toTransfer = (r: SettlementRow) => ({
  id: r.id,
  fromUserId: r.fromUserId,
  toUserId: r.toUserId,
  amount: r.amount.toString(),
  currency: r.currency,
  status: r.status,
  settledOutside: r.settledOutside,
  settledOutsideBy: r.settledOutsideBy,
  updatedAt: r.updatedAt.toISOString(),
});

/** Confirmed payments from plans that were replaced by a reopen (test report B3). */
async function earlierPayments(db: Db, tripId: string) {
  const rows = await db
    .select({ s: settlements })
    .from(settlements)
    .innerJoin(settlementPlans, eq(settlementPlans.id, settlements.planId))
    .where(and(eq(settlements.tripId, tripId), isNotNull(settlementPlans.supersededAt), eq(settlements.status, 'confirmed')))
    .orderBy(asc(settlementPlans.version), asc(settlements.position));
  return rows.map((r) => toTransfer(r.s));
}

function plan(b: BalancesResponse) {
  return planSettlement(b.balances.map((r) => ({ userId: r.userId, net: BigInt(r.net) })));
}

/** Stored plan (completed trip) or a live preview (active trip). */
export async function settlementView(db: Db, trip: TripRow): Promise<SettlementResponse> {
  const balances = await tripBalances(db, trip);
  const allZero = balances.balances.every((b) => b.net === '0');
  const earlier = [
    ...await earlierPayments(db, trip.id),
    ...((trip.board as TripBoard).payments??[]).map(p=>({...p,status:'confirmed' as const,settledOutside:false,settledOutsideBy:null}))
  ];

  if (trip.status === 'active') {
    const p = plan(balances);
    return {
      state: 'preview',
      planVersion: null,
      algorithm: p.algorithm,
      provenOptimal: p.provenOptimal,
      nonZeroCount: p.nonZeroCount,
      baseCurrency: trip.baseCurrency,
      transfers: p.transfers.map((t) => ({
        id: null,
        fromUserId: t.from,
        toUserId: t.to,
        amount: t.amount.toString(),
        currency: trip.baseCurrency,
        status: 'pending',
        settledOutside: false,
        settledOutsideBy: null,
        updatedAt: null,
      })),
      earlier,
      progress: { confirmed: 0, total: p.transfers.length, fullySettled: false },
    };
  }

  const [current] = await db
    .select()
    .from(settlementPlans)
    .where(and(eq(settlementPlans.tripId, trip.id), isNull(settlementPlans.supersededAt)))
    .limit(1);
  if (!current) throw new HttpError(500, 'INTERNAL', 'Completed trip has no settlement plan');
  const rows = await db.select().from(settlements).where(eq(settlements.planId, current.id)).orderBy(asc(settlements.position), asc(settlements.id));
  const live = rows.filter((r) => r.status !== 'cancelled');
  const confirmed = live.filter((r) => r.status === 'confirmed').length;
  return {
    state: 'plan',
    planVersion: current.version,
    algorithm: current.algorithm,
    provenOptimal: current.isProvenOptimal,
    nonZeroCount: (current.balancesSnapshot as { nonZeroCount?: number }).nonZeroCount ?? live.length,
    baseCurrency: trip.baseCurrency,
    transfers: rows.map(toTransfer),
    earlier,
    // Fully settled = every transfer confirmed by its recipient AND every balance at zero.
    // Generating a plan alone never counts (SPEC §13).
    progress: { confirmed, total: live.length, fullySettled: confirmed === live.length && allZero },
  };
}

export const settlementRoutes = new Hono<Env>();
settlementRoutes.use('*', requireAuth);

settlementRoutes.get('/:id/archive',async c=>{
 const db=c.var.db,id=uuidParam(c,'id'),me=currentUser(c);
 await membership(db,id,me.id);
 const {receiptPages:r,expenses:x,paymentProofs:p}=schema;
 const pages=await db.select({id:r.expenseId,page:r.page}).from(r).innerJoin(x,eq(x.id,r.expenseId)).where(and(eq(x.tripId,id),isNull(x.deletedAt)));
 const transfers=await db.select({row:settlements,proof:p.settlementId}).from(settlements).leftJoin(p,eq(p.settlementId,settlements.id)).where(eq(settlements.tripId,id));
 const events=await db.select({event:settlementEvents}).from(settlementEvents).innerJoin(settlements,eq(settlements.id,settlementEvents.settlementId)).where(eq(settlements.tripId,id)).orderBy(asc(settlementEvents.createdAt));
 return c.json({pages,history:{transfers:transfers.map(({row})=>({...row,amount:row.amount.toString()})),events:events.map(r=>r.event)},proofs:transfers.flatMap(({row,proof})=>proof&&[row.fromUserId,row.toUserId].includes(me.id)?[proof]:[])});
});

settlementRoutes.get('/:id/settlement', async (c) => {
  const me = currentUser(c);
  const { trip } = await viewAccess(c.var.db, uuidParam(c, 'id'), me);
  return c.json(await settlementView(c.var.db, trip));
});

/** Owner finishes the trip: expenses lock and the minimum-transfer plan is stored. */
settlementRoutes.post('/:id/complete', async (c) => {
  const me = currentUser(c);
  const db = c.var.db;
  const tripId = uuidParam(c, 'id');
  const { role } = await membership(db, tripId, me.id);
  if (role !== 'owner') throw forbidden('Only the trip creator can finish the trip');

  const trip = await db.transaction(async (tx) => {
    const t = tx as unknown as Db;
    const [row] = await tx.select().from(trips).where(eq(trips.id, tripId)).for('update');
    if (!row || row.deletedAt) throw notFound('Trip not found');
    if (row.status !== 'active') throw new HttpError(409, 'TRIP_LOCKED', 'This trip is already finished');

    if((row.board as TripBoard).flags?.length)throw new HttpError(409,'CONFLICT','Resolve flagged expenses in Group tools first.');
    const balances = await tripBalances(t, row);
    const p = plan(balances);
    // Financial integrity: independently re-check the plan settles every balance to the cent.
    const nets = balances.balances.map((r) => ({ userId: r.userId, net: BigInt(r.net) }));
    if (!verifySettlement(nets, p.transfers)) throw new HttpError(500, 'INTERNAL', 'Settlement plan failed its integrity check');
    const [{ v } = { v: 0 }] = await tx.select({ v: max(settlementPlans.version) }).from(settlementPlans).where(eq(settlementPlans.tripId, tripId));
    const [stored] = await tx
      .insert(settlementPlans)
      .values({
        tripId,
        version: (v ?? 0) + 1,
        algorithm: p.algorithm,
        isProvenOptimal: p.provenOptimal,
        transferCount: p.transfers.length,
        balancesSnapshot: { balances: balances.balances, nonZeroCount: p.nonZeroCount },
        createdBy: me.id,
      })
      .returning();
    if (p.transfers.length) {
      const inserted = await tx
        .insert(settlements)
        .values(
          p.transfers.map((x, position) => ({
            position,
            planId: stored!.id,
            tripId,
            fromUserId: x.from,
            toUserId: x.to,
            amount: x.amount,
            currency: row.baseCurrency,
          })),
        )
        .returning({ id: settlements.id });
      await tx.insert(settlementEvents).values(inserted.map((s) => ({ settlementId: s.id, actorUserId: me.id, fromStatus: null, toStatus: 'pending' as const })));
    }
    const [updated] = await tx
      .update(trips)
      .set({ status: 'completed', completedAt: new Date(), updatedAt: new Date() })
      .where(eq(trips.id, tripId))
      .returning();
    return updated!;
  });
  return c.json(await settlementView(db, trip));
});

/**
 * Owner reopens a finished trip (e.g. someone forgot an expense). Not allowed while a transfer is
 * sent-but-unconfirmed or disputed. Pending transfers are cancelled; confirmed ones stay and keep
 * counting in balances, so the next plan only covers what's left.
 */
settlementRoutes.post('/:id/reopen', async (c) => {
  const me = currentUser(c);
  const db = c.var.db;
  const tripId = uuidParam(c, 'id');
  const { role } = await membership(db, tripId, me.id);
  if (role !== 'owner') throw forbidden('Only the trip creator can reopen the trip');
  const off = await db
    .select({ displayName: users.displayName, username: users.username })
    .from(tripMembers)
    .innerJoin(users, eq(users.id, tripMembers.userId))
    .where(and(eq(tripMembers.tripId, tripId), isNull(tripMembers.leftAt), isNotNull(users.disabledAt)));
  if (off.length) {
    const who = off.map((u) => `${u.displayName} (@${u.username})`).join(', ');
    throw new HttpError(
      409,
      'MEMBER_DISABLED',
      `This trip can’t be reopened because ${who} ${off.length === 1 ? 'has a disabled account' : 'have disabled accounts'}. PM @${SUPPORT_TELEGRAM} on Telegram for more info.`,
      { members: off },
    );
  }

  await db.transaction(async (tx) => {
    const [row] = await tx.select().from(trips).where(eq(trips.id, tripId)).for('update');
    if (!row || row.deletedAt) throw notFound('Trip not found');
    if (row.status !== 'completed') throw new HttpError(409, 'TRIP_LOCKED', 'Only finished trips can be reopened');
    const [current] = await tx
      .select()
      .from(settlementPlans)
      .where(and(eq(settlementPlans.tripId, tripId), isNull(settlementPlans.supersededAt)));
    if (current) {
      const inFlight = await tx
        .select({ id: settlements.id })
        .from(settlements)
        .where(and(eq(settlements.planId, current.id), inArray(settlements.status, ['sent', 'disputed'])))
        .limit(1);
      if (inFlight.length) {
        throw new HttpError(409, 'TRANSFER_IN_FLIGHT', 'A transfer has been sent but not confirmed yet. Sort that out first.');
      }
      const pending = await tx
        .update(settlements)
        .set({ status: 'cancelled', version: 2, updatedAt: new Date() })
        .where(and(eq(settlements.planId, current.id), eq(settlements.status, 'pending')))
        .returning({ id: settlements.id });
      if (pending.length) {
        await tx
          .insert(settlementEvents)
          .values(pending.map((s) => ({ settlementId: s.id, actorUserId: me.id, fromStatus: 'pending' as const, toStatus: 'cancelled' as const, note: 'Trip reopened' })));
      }
      await tx.update(settlementPlans).set({ supersededAt: new Date() }).where(eq(settlementPlans.id, current.id));
    }
    await tx.update(trips).set({ status: 'active', completedAt: null, updatedAt: new Date() }).where(eq(trips.id, tripId));
  });
  const { trip } = await membership(db, tripId, me.id);
  return c.json(await settlementView(db, trip));
});

// ---------- Phase 6: tracking transfers made in people's own banking apps ----------

type Status = 'pending' | 'sent' | 'confirmed' | 'disputed' | 'cancelled';
type Action = 'sent' | 'confirm' | 'dispute' | 'settle-outside';

/**
 * Who may move a transfer from which status to which (SPEC §13):
 *   sent     — the payer, from pending or disputed (re-sent after a dispute)
 *   confirm  — ONLY the recipient, from sent, pending (cash) or disputed (money turned up after all)
 *   dispute  — the recipient, from sent ("I haven't received it")
 *   settle-outside — the trip owner: "settled another way" (cash, offset…). If the owner is the
 *              recipient it's confirmed straight away (test report B1). Otherwise it only becomes
 *              "sent", flagged as settled another way, and the recipient accepts ("Got it") or
 *              disputes it, so the owner can't wipe a debt between two other people (run 3, F4).
 * Confirmed is final. ("cancelled" is only used internally when a trip is reopened.)
 */
const RULES: Record<Action, { to: Status; from: Status[]; who: 'payer' | 'recipient' | 'owner' }> = {
  sent: { to: 'sent', from: ['pending', 'disputed'], who: 'payer' },
  confirm: { to: 'confirmed', from: ['sent', 'pending', 'disputed'], who: 'recipient' },
  dispute: { to: 'disputed', from: ['sent'], who: 'recipient' },
  'settle-outside': { to: 'confirmed', from: ['pending', 'sent', 'disputed'], who: 'owner' },
};

const WHO_MSG = {
  payer: 'Only the person paying can mark this as sent',
  recipient: 'Only the person receiving the money can do that',
  owner: 'Only the trip creator can mark a transfer as settled another way',
} as const;

// The recipient confirms a real payment. Check the quoted outstanding amount under
// the trip lock to prevent stale partial payments from applying to a different plan.
settlementRoutes.post('/:id/received',async c=>{
 const tripId=uuidParam(c,'id'),me=currentUser(c);
 const input=await body(c,z.object({id:z.uuid(),transfer:z.uuid().nullable(),from:z.uuid(),to:z.uuid(),expected:z.string().regex(/^\d+$/),amount:z.string().max(20),actual:z.string().max(20),currency:z.string()}));
 await membership(c.var.db,tripId,me.id);
 const fresh=await c.var.db.transaction(async tx=>{
   const db=tx as unknown as Db;
   await tx.select({id:trips.id}).from(trips).where(eq(trips.id,tripId)).for('update');
   const {trip,role}=await membership(db,tripId,me.id);
   const b=trip.board as TripBoard;
   if(input.to!==me.id&&!(role==='owner'&&b.guests?.includes(input.to)))throw forbidden('Only the recipient may confirm.');
   if(b.payments?.some(p=>p.id===input.id))return trip;
   if(input.transfer)await tx.select({id:settlements.id}).from(settlements).where(and(eq(settlements.tripId,tripId),eq(settlements.id,input.transfer))).for('update');
   const view=await settlementView(db,trip);
   const due=view.transfers.find(t=>t.fromUserId===input.from&&t.toUserId===input.to&&t.id===input.transfer&&t.amount===input.expected&&t.status!=='confirmed'&&t.status!=='cancelled');
   if(!due)throw new HttpError(409,'CONFLICT','Balance changed. Refresh before recording payment.');
   let n:bigint;
   try{
     if(!isCurrencyCode(trip.baseCurrency)||!isCurrencyCode(input.currency))throw Error();
     n=parseAmount(input.amount,trip.baseCurrency);
     const paid=parseAmount(input.actual,input.currency);
     if(n<=0n||n>BigInt(due.amount)||paid<=0n||(input.currency===trip.baseCurrency&&paid!==n))throw Error();
   }catch{throw new HttpError(400,'VALIDATION','Check both amounts and the outstanding balance.')}
   if(due.id){
     const remaining=BigInt(due.amount)-n;
     const status=remaining?'pending':'cancelled';
     await tx.update(settlements).set({status,...(remaining?{amount:remaining}:{}),updatedAt:new Date(),settledOutside:false,settledOutsideBy:null}).where(eq(settlements.id,due.id));
     await tx.insert(settlementEvents).values({settlementId:due.id,actorUserId:me.id,fromStatus:due.status,toStatus:status,note:'Received '+input.currency+' '+input.actual+' against '+trip.baseCurrency+' '+input.amount});
   }
   (b.payments??=[]).push({id:input.id,fromUserId:input.from,toUserId:input.to,amount:String(n),currency:trip.baseCurrency,received:input.currency+' '+input.actual,actor:me.id,updatedAt:new Date().toISOString()});
   await tx.update(trips).set({board:b}).where(eq(trips.id,tripId));
   return {...trip,board:b};
 });
 return c.json(await settlementView(c.var.db,fresh));
});

export const transferRoutes = new Hono<Env>();
transferRoutes.use('*', requireAuth);

transferRoutes.on(['PUT','GET','DELETE'],'/:id/proof',async c=>{
 const db=c.var.db,me=currentUser(c),id=uuidParam(c,'id'),proof=schema.paymentProofs;
 const [s]=await db.select().from(settlements).where(eq(settlements.id,id));
 if(!s)throw notFound();
 await membership(db,s.tripId,me.id);
 const payer=me.id===s.fromUserId;
 if(!payer&&me.id!==s.toUserId)throw forbidden();
 if(c.req.method==='GET'){
   const [file]=await db.select().from(proof).where(eq(proof.settlementId,id));
   if(!file)throw notFound('No screenshot attached.');
   return c.body(new Uint8Array(file.image),200,{'Content-Type':file.mime});
 }
 if(!payer)throw forbidden();
 if(c.req.method==='DELETE'){await db.delete(proof).where(eq(proof.settlementId,id));return c.json({ok:true})}
 const image=Buffer.from(await c.req.arrayBuffer()),mime=sniffImage(image);
 if(!mime||image.length>300*1024)throw new HttpError(400,'VALIDATION','Use a JPEG or WebP up to 300 KB.');
 await db.insert(proof).values({settlementId:id,image,mime}).onConflictDoUpdate({target:proof.settlementId,set:{image,mime}});
 return c.json({ok:true});
});

for (const action of Object.keys(RULES) as Action[]) {
  transferRoutes.post(`/:id/${action}`, async (c) => {
    const me = currentUser(c);
    const db = c.var.db;
    const id = uuidParam(c, 'id');
    const rule = RULES[action];
    let note: string | null = null;
    if (action === 'dispute' || action === 'settle-outside') {
      const raw = (await c.req.json().catch(() => ({}))) as { note?: unknown };
      note = typeof raw.note === 'string' ? stripInvisible(raw.note).trim().slice(0, 300) || null : null;
      if (action === 'settle-outside') note = `Settled another way${note ? `: ${note}` : ''}`;
    }

    const [s0] = await db.select().from(settlements).where(eq(settlements.id, id)).limit(1);
    if (!s0) throw notFound('Transfer not found');
    const { trip, role } = await membership(db, s0.tripId, me.id);

    await db.transaction(async (tx) => {
      const [s] = await tx.select().from(settlements).where(eq(settlements.id, id)).for('update');
      if (!s) throw notFound('Transfer not found');
      const guests=(trip.board as TripBoard).guests??[];
      const represents=(id:string)=>id===me.id||(role==='owner'&&guests.includes(id));
      const allowed = rule.who === 'payer' ? represents(s.fromUserId) : rule.who === 'recipient' ? represents(s.toUserId) : role === 'owner';
      if (!allowed) throw forbidden(WHO_MSG[rule.who]);
      // Owner settling someone else's transfer only claims it; the recipient has the final say.
      const to: Status = action === 'settle-outside' && s.toUserId !== me.id ? 'sent' : rule.to;
      if (s.status === to && (action !== 'settle-outside' || s.settledOutside)) return; // already done: retrying is harmless
      const [p] = await tx.select().from(settlementPlans).where(eq(settlementPlans.id, s.planId));
      if (p?.supersededAt || trip.status !== 'completed') throw new HttpError(409, 'CONFLICT', 'This settle-up plan is no longer current');
      if (!rule.from.includes(s.status)) {
        const verb = { sent: 'mark as sent', confirm: 'confirm', dispute: 'dispute', 'settle-outside': 'mark as settled another way' }[action];
        throw new HttpError(409, 'CONFLICT', `Can’t ${verb} a transfer that is ${s.status}`);
      }
      await tx
        .update(settlements)
        .set({
          status: to,
          // Confirming keeps the "settled another way" label; anything else starts over.
          settledOutside: action === 'settle-outside' || (action === 'confirm' && s.settledOutside),
          settledOutsideBy: action === 'settle-outside' ? me.id : action === 'confirm' ? s.settledOutsideBy : null,
          version: s.version + 1,
          updatedAt: new Date(),
        })
        .where(eq(settlements.id, id));
      await tx.insert(settlementEvents).values({ settlementId: id, actorUserId: me.id, fromStatus: s.status, toStatus: to, note });
    });
    const { trip: fresh } = await membership(db, s0.tripId, me.id);
    return c.json(await settlementView(db, fresh));
  });
}

transferRoutes.get('/:id/events', async (c) => {
  const me = currentUser(c);
  const db = c.var.db;
  const id = uuidParam(c, 'id');
  const [s] = await db.select().from(settlements).where(eq(settlements.id, id)).limit(1);
  if (!s) throw notFound('Transfer not found');
  await viewAccess(db, s.tripId, me);
  const rows = await db
    .select({ e: settlementEvents, name: schema.users.displayName })
    .from(settlementEvents)
    .innerJoin(schema.users, eq(schema.users.id, settlementEvents.actorUserId))
    .where(eq(settlementEvents.settlementId, id))
    .orderBy(asc(settlementEvents.createdAt));
  return c.json({
    events: rows.map(({ e, name }) => ({
      fromStatus: e.fromStatus,
      toStatus: e.toStatus,
      actor: { userId: e.actorUserId, displayName: name },
      note: e.note,
      createdAt: e.createdAt.toISOString(),
    })),
  });
});
