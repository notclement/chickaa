import {
  CreateExpenseRequest,
  DeleteTripRequest,
  SetTripFxRateRequest,
  RECEIPT_MAX_BYTES,
  SUPPORT_TELEGRAM,
  UpdateExpenseRequest,
  type TripBoard, type BalancesResponse,
  type Expense,
  type ExpenseListResponse,
  type ExpenseRevisionsResponse,
  type FxRateResponse,
  type RateChoice,
  type SplitRequest,
  type TripFxRatesResponse,
} from '@chickaa/contracts';
import {
  buildExpense,
  computeBalances,
  FinanceError,
  isCurrencyCode,
  isExpenseCategory,
  parseAmount,
  parsePercent,
  parseRate,
  rateFromLiteral,
  rateToString,
  seedFrom,
  type CurrencyCode,
  type SplitInput,
} from '@chickaa/core';
import { schema, type Db } from '@chickaa/db';
import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import { Hono } from 'hono';
import type { z } from 'zod';
import { sha256 } from '../auth/crypto.ts';
import { currentUser, requireAuth } from '../auth/session.ts';
import { apiRate } from '../fx/rates.ts';
import { body, forbidden, HttpError, isUniqueViolation, notFound, uuidParam } from '../lib/http.ts';
import type { Env } from '../lib/types.ts';
import { grantReferralReward } from '../lib/users.ts';
import { rateLimit } from '../lib/rateLimit.ts';
import { sniffImage } from './avatars.ts';
import { isRealDate } from '@chickaa/contracts';
import {notifyMembers} from './options.ts';
import {activeSupporter} from '../lib/access.ts';
import { membership, viewAccess } from './trips.ts';

const { trips, tripMembers, users, expenses, expensePayers, expenseSplits, expenseRevisions, expenseReceipts, tripFxRates, settlements } = schema;

type ExpenseRow = typeof expenses.$inferSelect;
type TripRow = typeof trips.$inferSelect;
type Fields = Omit<z.output<typeof CreateExpenseRequest>, 'clientId'>;


// ---------- helpers ----------

function financeToHttp(err: unknown): never {
  if (err instanceof FinanceError) {
    throw new HttpError(400, 'VALIDATION', err.message, err.field ? { fields: { [err.field]: err.message } } : undefined);
  }
  throw err;
}

/** Key-sorted JSON so the same expense always hashes the same (idempotent retries). */
function stableStringify(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stableStringify).join(',')}]`;
  if (v && typeof v === 'object') {
    return `{${Object.keys(v)
      .sort()
      .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
      .map((k) => `${JSON.stringify(k)}:${stableStringify((v as Record<string, unknown>)[k])}`)
      .join(',')}}`;
  }
  return JSON.stringify(v);
}

async function memberIds(db: Db, tripId: string): Promise<string[]> {
  const rows = await db
    .select({ userId: tripMembers.userId })
    .from(tripMembers)
    .where(and(eq(tripMembers.tripId, tripId), isNull(tripMembers.leftAt)))
    .orderBy(asc(tripMembers.joinedAt), asc(tripMembers.userId));
  return rows.map((r) => r.userId);
}

interface RateDecision {
  rate: string;
  source: 'same_currency' | 'api' | 'trip_fixed' | 'manual';
  date: string;
}

async function tripFixedRate(db: Db, tripId: string, currency: string) {
  const [row] = await db
    .select()
    .from(tripFxRates)
    .where(and(eq(tripFxRates.tripId, tripId), eq(tripFxRates.currency, currency)))
    .limit(1);
  return row ? rateToString(rateFromLiteral(row.rate)) : null;
}

/**
 * Guard against typos like 1000000 instead of 0.3 (test report U2): a typed rate more than 100×
 * away from the day's official rate is refused. (The app also asks to confirm anything >20% off.)
 * If the official rate can't be fetched, the typed rate is accepted.
 */
/**
 * Refuses a typed rate that's far from the published rate for that date: more than `limit` times
 * off. Expenses use 10× (100× once the person has confirmed it; test report run 3, F7); trip rates
 * use 100×. Skipped if the rate service is unreachable.
 */
async function assertPlausibleRate(db: Db, fx: Env['Variables']['fx'], from: string, to: string, date: string, value: string, limit: bigint) {
  let ref: string;
  let refDate: string;
  try {
    ({ rate: ref, date: refDate } = await apiRate(db, fx, from, to, date));
  } catch {
    return;
  }
  const a = parseRate(value);
  const b = parseRate(ref);
  // Compare a/b against [1/limit, limit] with exact integers: a.num·10^b.scale vs b.num·10^a.scale.
  const left = a.num * 10n ** BigInt(b.scale);
  const right = b.num * 10n ** BigInt(a.scale);
  if (left > right * limit || left * limit < right) {
    const msg = `That rate looks wrong: the rate for ${refDate} is about 1 ${from} = ${ref} ${to}`;
    throw new HttpError(400, 'VALIDATION', msg, { fields: { rate: msg } });
  }
}

/** Decides the exchange rate for an expense. Network calls happen here, outside the DB transaction. */
async function decideRate(
  db: Db,
  fx: Env['Variables']['fx'],
  trip: TripRow,
  f: Fields,
  keep?: ExpenseRow,
): Promise<RateDecision> {
  if (f.currency === trip.baseCurrency) return { rate: '1', source: 'same_currency', date: f.expenseDate };
  const choice: RateChoice | undefined = f.rate;
  if (!choice) throw new HttpError(400, 'VALIDATION', 'Choose an exchange rate', { fields: { rate: 'Choose an exchange rate' } });

  // Editing an expense without changing currency/date/rate type keeps its original rate: historical
  // rates never change by themselves (SPEC §9).
  if (keep && keep.originalCurrency === f.currency && keep.expenseDate === f.expenseDate && keep.rateSource === choice.source && choice.source !== 'manual') {
    return { rate: rateToString(rateFromLiteral(keep.exchangeRate)), source: keep.rateSource, date: keep.rateDate };
  }

  switch (choice.source) {
    case 'manual': {
      let value: string;
      try {
        value = rateToString(parseRate(choice.value));
      } catch (err) {
        if (err instanceof FinanceError) throw new HttpError(400, 'VALIDATION', err.message, { fields: { rate: err.message } });
        throw err;
      }
      await assertPlausibleRate(db, fx, f.currency, trip.baseCurrency, f.expenseDate, value, choice.confirmed ? 100n : 10n);
      return { rate: value, source: 'manual', date: f.expenseDate };
    }
    case 'trip_fixed': {
      const r = await tripFixedRate(db, trip.id, f.currency);
      if (!r) throw new HttpError(400, 'VALIDATION', `This trip has no fixed rate for ${f.currency}`, { fields: { rate: 'No trip rate set' } });
      return { rate: r, source: 'trip_fixed', date: f.expenseDate };
    }
    case 'api': {
      const r = await apiRate(db, fx, f.currency, trip.baseCurrency, f.expenseDate);
      return { rate: r.rate, source: 'api', date: r.date };
    }
  }
}

function toSplitInput(split: SplitRequest, currency: CurrencyCode): SplitInput {
  switch (split.type) {
    case 'equal':
      return { type: 'equal', participants: split.participants };
    case 'exact': {
      // Rows of 0 mean "not sharing this": drop them instead of storing 0 shares (test report U7).
      const amounts = split.amounts.map((a) => ({ userId: a.userId, amount: parseAmount(a.amount, currency) })).filter((a) => a.amount !== 0n);
      return { type: 'exact', amounts };
    }
    case 'percentage':
      return { type: 'percentage', percents: split.percents.map((p) => ({ userId: p.userId, basisPoints: parsePercent(p.percent) })) };
    case 'shares':
      return { type: 'shares', shares: split.shares };
  }
}

function splitUserIds(split: SplitRequest): string[] {
  switch (split.type) {
    case 'equal':
      return split.participants;
    case 'exact':
      return split.amounts.map((a) => a.userId);
    case 'percentage':
      return split.percents.map((p) => p.userId);
    case 'shares':
      return split.shares.map((s) => s.userId);
  }
}

/** Validates and computes all amounts with the shared financial engine. */
function compute(trip: TripRow, f: Fields, rate: RateDecision, members: string[], seed: number) {
  if (!isCurrencyCode(trip.baseCurrency)) throw new HttpError(500, 'INTERNAL', 'Bad trip currency');
  const currency = f.currency as CurrencyCode;
  const everyone = new Set(members);
  for (const id of [...f.payers.map((p) => p.userId), ...splitUserIds(f.split)]) {
    if (!everyone.has(id)) throw new HttpError(400, 'VALIDATION', 'Everyone on an expense must be a member of the trip');
  }
  try {
    const total = parseAmount(f.amount, currency);
    const split = toSplitInput(f.split, currency);
    const built = buildExpense({
      total,
      currency,
      baseCurrency: trip.baseCurrency,
      rate: rate.rate,
      payers: f.payers.map((p) => ({ userId: p.userId, amount: parseAmount(p.amount, currency) })),
      split,
      seed,
    });
    const inputs = new Map<string, { bp: number | null; shares: number | null; amount: bigint | null }>();
    if (split.type === 'percentage') split.percents.forEach((p) => inputs.set(p.userId, { bp: p.basisPoints, shares: null, amount: null }));
    if (split.type === 'shares') split.shares.forEach((s) => inputs.set(s.userId, { bp: null, shares: s.shares, amount: null }));
    if (split.type === 'exact') split.amounts.forEach((a) => inputs.set(a.userId, { bp: null, shares: null, amount: a.amount }));
    return { built, inputs };
  } catch (err) {
    financeToHttp(err);
  }
}

async function writeLines(tx: Db, expenseId: string, c: ReturnType<typeof compute>) {
  await tx.insert(expensePayers).values(c.built.payers.map((p) => ({ expenseId, userId: p.userId, amountOriginal: p.original, amountBase: p.base })));
  await tx.insert(expenseSplits).values(
    c.built.splits.map((s) => {
      const i = c.inputs.get(s.userId);
      return {
        expenseId,
        userId: s.userId,
        shareOriginal: s.original,
        shareBase: s.base,
        inputPercentageBp: i?.bp ?? null,
        inputShares: i?.shares ?? null,
        inputAmount: i?.amount ?? null,
      };
    }),
  );
}

export async function loadExpenses(db: Db, where: { tripId?: string; ids?: string[]; includeDeleted?: boolean }): Promise<Expense[]> {
  const conds = [];
  if (where.tripId) conds.push(eq(expenses.tripId, where.tripId));
  if (where.ids) conds.push(inArray(expenses.id, where.ids.length ? where.ids : ['00000000-0000-0000-0000-000000000000']));
  if (!where.includeDeleted) conds.push(isNull(expenses.deletedAt));
  const rows = await db
    .select()
    .from(expenses)
    .where(and(...conds))
    .orderBy(desc(expenses.expenseDate), desc(expenses.createdAt));
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);
  // Payers/splits come back in member join order (then user id) so lists are stable everywhere.
  const tripIds = [...new Set(rows.map((r) => r.tripId))];
  const [payers, splits, order] = await Promise.all([
    db.select().from(expensePayers).where(inArray(expensePayers.expenseId, ids)),
    db.select().from(expenseSplits).where(inArray(expenseSplits.expenseId, ids)),
    db
      .select({ tripId: tripMembers.tripId, userId: tripMembers.userId })
      .from(tripMembers)
      .where(inArray(tripMembers.tripId, tripIds))
      .orderBy(asc(tripMembers.joinedAt), asc(tripMembers.userId)),
  ]);
  const rank = new Map(order.map((m, i) => [`${m.tripId}:${m.userId}`, i]));
  const tripOf = new Map(rows.map((r) => [r.id, r.tripId]));
  const byMember = <T extends { expenseId: string; userId: string }>(a: T, b: T) =>
    (rank.get(`${tripOf.get(a.expenseId)}:${a.userId}`) ?? 1e9) - (rank.get(`${tripOf.get(b.expenseId)}:${b.userId}`) ?? 1e9) ||
    a.userId.localeCompare(b.userId);
  payers.sort(byMember);
  splits.sort(byMember);
  // Group once (O(n)) instead of filtering per expense (O(n²) on big trips).
  const group = <T extends { expenseId: string }>(list: T[]) => {
    const m = new Map<string, T[]>();
    for (const x of list) {
      const arr = m.get(x.expenseId);
      if (arr) arr.push(x);
      else m.set(x.expenseId, [x]);
    }
    return m;
  };
  const payersOf = group(payers);
  const splitsOf = group(splits);
  return rows.map((e) => serialize(e, payersOf.get(e.id) ?? [], splitsOf.get(e.id) ?? []));
}

function serialize(
  e: ExpenseRow,
  payers: (typeof expensePayers.$inferSelect)[],
  splits: (typeof expenseSplits.$inferSelect)[],
): Expense {
  return {
    id: e.id,
    tripId: e.tripId,
    clientId: e.clientId,
    description: e.description,
    category: isExpenseCategory(e.category) ? e.category : 'other',
    notes: e.notes,
    receiptVersion: e.receiptVersion,
    expenseDate: e.expenseDate,
    currency: e.originalCurrency,
    amount: e.originalAmount.toString(),
    baseCurrency: e.baseCurrency,
    baseAmount: e.baseAmount.toString(),
    rate: rateToString(rateFromLiteral(e.exchangeRate)),
    rateSource: e.rateSource,
    rateDate: e.rateDate,
    splitType: e.splitType,
    payers: payers.map((p) => ({ userId: p.userId, amount: p.amountOriginal.toString(), baseAmount: p.amountBase.toString() })),
    splits: splits.map((s) => ({
      userId: s.userId,
      amount: s.shareOriginal.toString(),
      baseAmount: s.shareBase.toString(),
      percentBp: s.inputPercentageBp,
      shares: s.inputShares,
    })),
    createdBy: e.createdBy,
    createdAt: e.createdAt.toISOString(),
    updatedAt: e.updatedAt.toISOString(),
    version: e.version,
    deleted: !!e.deletedAt,
  };
}

async function lockTrip(tx: Db, tripId: string): Promise<TripRow> {
  const [t] = await tx.select().from(trips).where(eq(trips.id, tripId)).for('update');
  if (!t || t.deletedAt) throw notFound('Trip not found');
  if (t.status !== 'active') throw new HttpError(409, 'TRIP_LOCKED', 'This trip is completed. Ask the owner to reopen it to change expenses.');
  return t;
}

async function addRevision(tx: Db, expenseId: string, version: number, action: 'create' | 'update' | 'delete', actor: string) {
  const [e] = await loadExpenses(tx, { ids: [expenseId], includeDeleted: true });
  await tx.insert(expenseRevisions).values({ expenseId, version, action, snapshot: e as unknown as object, actorUserId: actor });
}

// ---------- trip-scoped routes: /trips/:id/... ----------

export const tripExpenseRoutes = new Hono<Env>();
tripExpenseRoutes.use('*', requireAuth);

/**
 * The trip's expense list. Big trips are the heaviest read, so it carries a cheap version tag
 * (count, total version and last change of all the trip's expenses, deleted included): when the
 * phone already has that version it gets "304 Not Modified" without the list being loaded at all
 * (test report run 3, O4). Any add, edit or delete changes the tag.
 */
tripExpenseRoutes.get('/:id/expenses', async (c) => {
  const me = currentUser(c);
  const tripId = uuidParam(c, 'id');
  await viewAccess(c.var.db, tripId, me);
  const [v] = await c.var.db
    .select({
      n: sql<number>`count(*)::int`,
      versions: sql<string>`coalesce(sum(${expenses.version}), 0)::text`,
      last: sql<string>`coalesce(floor(extract(epoch from max(${expenses.updatedAt})) * 1000), 0)::text`,
    })
    .from(expenses)
    .where(eq(expenses.tripId, tripId));
  const tag = `"x${v!.n}.${v!.versions}.${v!.last}"`;
  if (c.req.header('If-None-Match')?.split(',').some((t) => t.trim().replace(/^W\//, '') === tag)) {
    return c.body(null, 304, { ETag: tag });
  }
  c.header('ETag', tag);
  const res: ExpenseListResponse = { expenses: await loadExpenses(c.var.db, { tripId }) };
  return c.json(res);
});

tripExpenseRoutes.post('/:id/expenses', async (c) => {
  const me = currentUser(c);
  const db = c.var.db;
  const tripId = uuidParam(c, 'id');
  const { trip } = await membership(db, tripId, me.id);
  if(c.req.header('X-Import')&&me.id!==trip.createdBy)throw forbidden('Only the trip owner can import.');
  const queued=c.req.header('X-Queued-User');
  if(queued&&queued!==me.id)throw forbidden('Sign in with the account that created this entry.');
  const input = await body(c, CreateExpenseRequest);
  const dates=c.req.header('X-Cloud-Dates')?.split(',')??[];
  if(dates.length){
    if(!me.supporter.active)throw forbidden('Cloud scheduling requires Supporter.');
    if(dates.length>90||dates.some((day,i)=>!/^\d{4}-\d{2}-\d{2}$/.test(day)||!isRealDate(day)||day<=(dates[i-1]??input.expenseDate)))throw new HttpError(400,'VALIDATION','Check repeat dates.');
  }
  const { clientId, ...fields } = input;
  const payloadHash = sha256(stableStringify(dates.length?{fields,dates}:fields));

  // Same clientId again (retry after a lost response): return what we already saved.
  const replay = async () => {
    const [existing] = await db.select().from(expenses).where(and(eq(expenses.tripId, tripId), eq(expenses.clientId, clientId)));
    if (!existing) return null;
    if (existing.payloadHash !== payloadHash) {
      throw new HttpError(409, 'CONFLICT', 'This expense was already saved with different details');
    }
    const [e] = await loadExpenses(db, { ids: [existing.id], includeDeleted: true });
    return c.json(e!, 200);
  };
  const early = await replay();
  if (early) return early;

  const rate = await decideRate(db, c.var.fx, trip, fields);

  try {
    const id = await db.transaction(async (tx) => {
      const t = await lockTrip(tx as unknown as Db, tripId);
      const members = await memberIds(tx as unknown as Db, tripId);
      const revision=c.req.header('X-Receipt-Revision');
      const board=t.board as TripBoard;
      if(revision){
        if(board.bill?.creator!==me.id||board.bill.revision!==revision)
          throw new HttpError(409,'CONFLICT','Receipt selections changed. Review and apply the latest shares.');
        delete board.bill;
        await tx.update(trips).set({board}).where(eq(trips.id,tripId));
      }
      const saved=await insertLedger(tx as unknown as Db,t,me.id,input,rate,payloadHash,members);
      if(dates.length){
        if(!await activeSupporter(tx as unknown as Db,me.id))throw forbidden('Cloud scheduling requires Supporter.');
        await tx.insert(schema.repeats).values({userId:me.id,tripId,source:saved,dates,due:dates[0]!,request:input});
      }
      return saved;
    });
    const [e] = await loadExpenses(db, { ids: [id] });
    void notifyMembers(db,tripId,me.id).catch(()=>console.warn('Trip notification unavailable'));
    return c.json(e!, 201);
  } catch (err) {
    if (isUniqueViolation(err)) {
      const again = await replay();
      if (again) return again;
    }
    throw err;
  }
});

type Net = Map<string, bigint>;
/** Per-person effect of one expense on balances: what they paid minus their share (base currency). */
function netOf(payers: { userId: string; base: bigint }[], splits: { userId: string; base: bigint }[]): Net {
  const m: Net = new Map();
  for (const p of payers) m.set(p.userId, (m.get(p.userId) ?? 0n) + p.base);
  for (const s of splits) m.set(s.userId, (m.get(s.userId) ?? 0n) - s.base);
  return m;
}
/** The expense's current effect, from its stored lines. */
async function storedNet(db: Db, expenseId: string): Promise<Net> {
  const [p, s] = await Promise.all([
    db.select({ userId: expensePayers.userId, base: expensePayers.amountBase }).from(expensePayers).where(eq(expensePayers.expenseId, expenseId)),
    db.select({ userId: expenseSplits.userId, base: expenseSplits.shareBase }).from(expenseSplits).where(eq(expenseSplits.expenseId, expenseId)),
  ]);
  return netOf(p, s);
}

/**
 * A change (add, edit or delete) may not move a disabled person's balance: they can't pay or
 * confirm anything, so nobody could settle it (test report run 3, F5). Edits that leave their
 * part alone (a new description, someone else's share) are fine (F6).
 */
async function assertDisabledUnaffected(db: Db, before: Net, after: Net): Promise<void> {
  const moved = [...new Set([...before.keys(), ...after.keys()])].filter((id) => (before.get(id) ?? 0n) !== (after.get(id) ?? 0n));
  if (!moved.length) return;
  const off = await db
    .select({ displayName: users.displayName, username: users.username })
    .from(users)
    .where(and(inArray(users.id, moved), isNotNull(users.disabledAt)));
  if (off.length) {
    const who = off.map((u) => `${u.displayName} (@${u.username})`).join(', ');
    throw new HttpError(
      409,
      'MEMBER_DISABLED',
      `${who} ${off.length === 1 ? 'has a disabled account' : 'have disabled accounts'}, so this change can’t move their balance. Keep their part as it is, or PM @${SUPPORT_TELEGRAM} on Telegram.`,
    );
  }
}
const sameNet = (a: Net, b: Net) =>
  [...new Set([...a.keys(), ...b.keys()])].every((id) => (a.get(id) ?? 0n) === (b.get(id) ?? 0n));
const builtNet = (b: { payers: { userId: string; base: bigint }[]; splits: { userId: string; base: bigint }[] }) => netOf(b.payers, b.splits);

/** Current balances for a trip (non-deleted expenses + confirmed transfers). */
export async function tripBalances(db: Db, trip: TripRow): Promise<BalancesResponse> {
  const [list, members, transfers] = await Promise.all([
    loadExpenses(db, { tripId: trip.id }),
    memberIds(db, trip.id),
    db.select().from(settlements).where(and(eq(settlements.tripId, trip.id), eq(settlements.status, 'confirmed'))),
  ]);
  const { balances, totalSpent } = computeBalances({
    members,
    expenses: list.map((e) => ({
      payers: e.payers.map((p) => ({ userId: p.userId, base: BigInt(p.baseAmount) })),
      splits: e.splits.map((s) => ({ userId: s.userId, base: BigInt(s.baseAmount) })),
    })),
    transfers: [
      ...transfers.map(t=>({fromUserId:t.fromUserId,toUserId:t.toUserId,amount:t.amount,status:t.status})),
      ...((trip.board as TripBoard).payments??[]).map(t=>({fromUserId:t.fromUserId,toUserId:t.toUserId,amount:BigInt(t.amount),status:'confirmed' as const}))
    ],
  });
  // Mutual opt-in only. The first member in join order handles the combined net.
  const pair=(trip.board as TripBoard).pair??{};
  for(const [i,person] of balances.entries()){
    const other=balances.find((b,j)=>j>i&&b.userId===pair[person.userId]&&pair[b.userId]===person.userId);
    if(other){person.net+=other.net;other.net=0n}
  }
  return {
    baseCurrency: trip.baseCurrency,
    totalSpent: totalSpent.toString(),
    expenseCount: list.length,
    balances: balances.map((b) => ({
      userId: b.userId,
      paid: b.paid.toString(),
      share: b.share.toString(),
      transfersOut: b.transfersOut.toString(),
      transfersIn: b.transfersIn.toString(),
      net: b.net.toString(),
    })),
  };
}

tripExpenseRoutes.get('/:id/balances', async (c) => {
  const me = currentUser(c);
  const { trip } = await viewAccess(c.var.db, uuidParam(c, 'id'), me);
  return c.json(await tripBalances(c.var.db, trip));
});

/**
 * Owner deletes a trip, only once everything is tallied up (every balance exactly zero) and no
 * transfer is half-way (sent but not confirmed, or disputed). Soft delete: hidden everywhere,
 * records kept for audit.
 */
tripExpenseRoutes.delete('/:id', async (c) => {
  const me = currentUser(c);
  const db = c.var.db;
  const tripId = uuidParam(c, 'id');
  const { trip, role } = await membership(db, tripId, me.id);
  if (role !== 'owner') throw forbidden('Only the trip creator can delete the trip');
  const { confirmName } = await body(c, DeleteTripRequest);
  if (confirmName.trim() !== trip.name.trim()) {
    throw new HttpError(400, 'VALIDATION', 'Type the trip name exactly to confirm', { fields: { confirmName: 'Doesn’t match the trip name' } });
  }

  await db.transaction(async (tx) => {
    const [t] = await tx.select().from(trips).where(eq(trips.id, tripId)).for('update');
    if (!t || t.deletedAt) throw notFound('Trip not found');
    const b = await tripBalances(tx as unknown as Db, t);
    const open = b.balances.filter((r) => r.net !== '0');
    if (open.length) {
      throw new HttpError(409, 'TRIP_NOT_SETTLED', 'Everyone must be settled up (all balances at zero) before the trip can be deleted', {
        balances: open,
      });
    }
    const inFlight = await tx
      .select({ id: settlements.id })
      .from(settlements)
      .where(and(eq(settlements.tripId, tripId), inArray(settlements.status, ['sent', 'disputed'])))
      .limit(1);
    if (inFlight.length) throw new HttpError(409, 'TRIP_NOT_SETTLED', 'A transfer is still waiting to be confirmed');
    await tx.update(trips).set({ deletedAt: new Date(), deletedBy: me.id, updatedAt: new Date() }).where(eq(trips.id, tripId));
    await tx
      .update(schema.invitations)
      .set({ revokedAt: new Date() })
      .where(and(eq(schema.invitations.tripId, tripId), isNull(schema.invitations.revokedAt)));
  });
  return c.json({ ok: true });
});

/** Suggested rate for the add-expense form: the trip's fixed rate if set, else the daily API rate. */
tripExpenseRoutes.get('/:id/fx-rate', async (c) => {
  const me = currentUser(c);
  const db = c.var.db;
  const tripId = uuidParam(c, 'id');
  const { trip } = await membership(db, tripId, me.id);
  const currency = (c.req.query('currency') ?? '').toUpperCase();
  const date = c.req.query('date') ?? new Date().toISOString().slice(0, 10);
  if (!isCurrencyCode(currency) || !isRealDate(date)) throw new HttpError(400, 'VALIDATION', 'Bad currency or date');
  let res: FxRateResponse;
  if (currency === trip.baseCurrency) {
    res = { from: currency, to: trip.baseCurrency, rate: '1', date, source: 'same_currency', provider: null };
  } else {
    const fixed = await tripFixedRate(db, tripId, currency);
    if (fixed) res = { from: currency, to: trip.baseCurrency, rate: fixed, date, source: 'trip_fixed', provider: null };
    else {
      const r = await apiRate(db, c.var.fx, currency, trip.baseCurrency, date);
      res = { from: currency, to: trip.baseCurrency, rate: r.rate, date: r.date, source: 'api', provider: r.provider };
    }
  }
  return c.json(res);
});

tripExpenseRoutes.get('/:id/fx-rates', async (c) => {
  const me = currentUser(c);
  const tripId = uuidParam(c, 'id');
  await viewAccess(c.var.db, tripId, me);
  const rows = await c.var.db.select().from(tripFxRates).where(eq(tripFxRates.tripId, tripId)).orderBy(asc(tripFxRates.currency));
  const res: TripFxRatesResponse = {
    rates: rows.map((r) => ({ currency: r.currency, rate: rateToString(rateFromLiteral(r.rate)), setAt: r.setAt.toISOString(), setBy: r.setBy })),
  };
  return c.json(res);
});

/** Owner fixes a rate for the whole trip (e.g. the rate you actually got at the money changer). */
tripExpenseRoutes.put('/:id/fx-rates/:currency', async (c) => {
  const me = currentUser(c);
  const db = c.var.db;
  const tripId = uuidParam(c, 'id');
  const { trip, role } = await membership(db, tripId, me.id);
  if (role !== 'owner') throw forbidden('Only the trip owner can set trip exchange rates');
  const currency = c.req.param('currency').toUpperCase();
  if (!isCurrencyCode(currency) || currency === trip.baseCurrency) throw new HttpError(400, 'VALIDATION', 'Pick a currency other than the trip’s');
  const { rate } = await body(c, SetTripFxRateRequest);
  let value: string;
  try {
    value = rateToString(parseRate(rate));
  } catch (err) {
    financeToHttp(err);
  }
  await assertPlausibleRate(db, c.var.fx, currency, trip.baseCurrency, new Date().toISOString().slice(0, 10), value, 100n);
  await db
    .insert(tripFxRates)
    .values({ tripId, currency, rate: value, setBy: me.id })
    .onConflictDoUpdate({ target: [tripFxRates.tripId, tripFxRates.currency], set: { rate: value, setBy: me.id, setAt: new Date() } });
  return c.json({ currency, rate: value });
});

tripExpenseRoutes.delete('/:id/fx-rates/:currency', async (c) => {
  const me = currentUser(c);
  const tripId = uuidParam(c, 'id');
  const { role } = await membership(c.var.db, tripId, me.id);
  if (role !== 'owner') throw forbidden('Only the trip owner can change trip exchange rates');
  await c.var.db
    .delete(tripFxRates)
    .where(and(eq(tripFxRates.tripId, tripId), eq(tripFxRates.currency, c.req.param('currency').toUpperCase())));
  return c.json({ ok: true });
});

// ---------- expense routes: /expenses/:id ----------

export const expenseRoutes = new Hono<Env>();
expenseRoutes.use('*', requireAuth);

async function expenseForMember(db: Db, id: string, userId: string) {
  const [e] = await db.select().from(expenses).where(eq(expenses.id, id)).limit(1);
  if (!e) throw notFound('Expense not found');
  const m = await membership(db, e.tripId, userId);
  return { expense: e, ...m };
}

/** Read-only variant: also lets the admin view expenses of trips they're not in. */
async function expenseForViewer(db: Db, id: string, user: { id: string; isAdmin: boolean }) {
  const [e] = await db.select().from(expenses).where(eq(expenses.id, id)).limit(1);
  if (!e) throw notFound('Expense not found');
  await viewAccess(db, e.tripId, user);
  return e;
}

function canEdit(e: ExpenseRow, role: 'owner' | 'member', userId: string) {
  return role === 'owner' || e.createdBy === userId;
}

expenseRoutes.get('/:id', async (c) => {
  const me = currentUser(c);
  const id = uuidParam(c, 'id');
  await expenseForViewer(c.var.db, id, me);
  const [e] = await loadExpenses(c.var.db, { ids: [id], includeDeleted: true });
  return c.json(e!);
});

expenseRoutes.put('/:id', async (c) => {
  const me = currentUser(c);
  const db = c.var.db;
  const id = uuidParam(c, 'id');
  const { expense, trip, role } = await expenseForMember(db, id, me.id);
  if (!canEdit(expense, role, me.id)) throw forbidden('Only whoever added this expense, or the trip owner, can change it');
  if (expense.deletedAt) throw new HttpError(410, 'NOT_FOUND', 'This expense was deleted');
  const { version, ...fields } = await body(c, UpdateExpenseRequest);
  const rate = await decideRate(db, c.var.fx, trip, fields, expense);

  await db.transaction(async (tx) => {
    const t = await lockTrip(tx as unknown as Db, expense.tripId);
    const [cur] = await tx.select().from(expenses).where(eq(expenses.id, id)).for('update');
    if (!cur || cur.deletedAt) throw new HttpError(410, 'NOT_FOUND', 'This expense was deleted');
    if (cur.version !== version) {
      const [current] = await loadExpenses(tx as unknown as Db, { ids: [id] });
      throw new HttpError(409, 'CONFLICT', 'Someone changed this expense while you were editing it', { current });
    }
    const members = await memberIds(tx as unknown as Db, expense.tripId);
    const before = await storedNet(tx as unknown as Db, id);
    // Leftover cents go by the expense's seed (F2). Expenses saved before that used seed 0: if
    // that reproduces what's stored, keep it, so an edit that doesn't touch the money (a new
    // description) never moves a cent, including a disabled person's (F6).
    const seeded = compute(t, fields, rate, members, seedFrom(expense.clientId));
    const legacy = sameNet(builtNet(seeded.built), before) ? null : compute(t, fields, rate, members, 0);
    const computed = legacy && sameNet(builtNet(legacy.built), before) ? legacy : seeded;
    await assertDisabledUnaffected(tx as unknown as Db, before, builtNet(computed.built));
    await tx.delete(expensePayers).where(eq(expensePayers.expenseId, id));
    await tx.delete(expenseSplits).where(eq(expenseSplits.expenseId, id));
    await tx
      .update(expenses)
      .set({
        description: fields.description,
          category: fields.category,
        notes: fields.notes || null,
        originalAmount: computed.built.total,
        originalCurrency: fields.currency,
        exchangeRate: computed.built.rate,
        rateSource: rate.source,
        rateDate: rate.date,
        baseAmount: computed.built.baseTotal,
        splitType: fields.split.type,
        expenseDate: fields.expenseDate,
        payloadHash: sha256(stableStringify(fields)),
        version: sql`${expenses.version} + 1`,
        updatedAt: new Date(),
      })
      .where(eq(expenses.id, id));
    await writeLines(tx as unknown as Db, id, computed);
    await addRevision(tx as unknown as Db, id, version + 1, 'update', me.id);
  });
  const [e] = await loadExpenses(db, { ids: [id] });
  return c.json(e!);
});

expenseRoutes.delete('/:id', async (c) => {
  const me = currentUser(c);
  const db = c.var.db;
  const id = uuidParam(c, 'id');
  const version = Number(c.req.query('version'));
  if (!Number.isInteger(version) || version < 1) throw new HttpError(400, 'VALIDATION', 'Missing version');
  const { expense, role } = await expenseForMember(db, id, me.id);
  if (!canEdit(expense, role, me.id)) throw forbidden('Only whoever added this expense, or the trip owner, can delete it');

  await db.transaction(async (tx) => {
    await lockTrip(tx as unknown as Db, expense.tripId);
    const [cur] = await tx.select().from(expenses).where(eq(expenses.id, id)).for('update');
    if (!cur || cur.deletedAt) throw new HttpError(410, 'NOT_FOUND', 'This expense was already deleted');
    if (cur.version !== version) {
      const [current] = await loadExpenses(tx as unknown as Db, { ids: [id] });
      throw new HttpError(409, 'CONFLICT', 'Someone changed this expense while you were looking at it', { current });
    }
    await assertDisabledUnaffected(tx as unknown as Db, await storedNet(tx as unknown as Db, id), new Map());
    // Soft delete: history (and the revision trail) stays.
    await tx
      .update(expenses)
      .set({ deletedAt: new Date(), deletedBy: me.id, version: sql`${expenses.version} + 1`, updatedAt: new Date() })
      .where(eq(expenses.id, id));
    await addRevision(tx as unknown as Db, id, version + 1, 'delete', me.id);
  });
  return c.json({ ok: true });
});

expenseRoutes.get('/:id/revisions', async (c) => {
  const me = currentUser(c);
  const id = uuidParam(c, 'id');
  await expenseForViewer(c.var.db, id, me);
  const rows = await c.var.db
    .select({ r: expenseRevisions, name: users.displayName })
    .from(expenseRevisions)
    .innerJoin(users, eq(users.id, expenseRevisions.actorUserId))
    .where(eq(expenseRevisions.expenseId, id))
    .orderBy(asc(expenseRevisions.version));
  const res: ExpenseRevisionsResponse = {
    revisions: rows.map(({ r, name }) => ({
      version: r.version,
      action: r.action,
      actor: { userId: r.actorUserId, displayName: name },
      createdAt: r.createdAt.toISOString(),
      snapshot: r.snapshot,
    })),
  };
  return c.json(res);
});

// ---------- receipt photos ----------

/**
 * PUT /expenses/:id/receipt — attach or replace the photo (raw JPEG/WebP body, ≤ RECEIPT_MAX_BYTES;
 * the browser shrinks it first). Anyone who can edit an expense can add the first photo. Doesn't touch the money, so it works on finished trips too.
 */
expenseRoutes.put('/:id/receipt', async (c) => {
  const me = currentUser(c);
  const db = c.var.db;
  const id = uuidParam(c, 'id');
  const { expense, role } = await expenseForMember(db, id, me.id);
  if (expense.deletedAt) throw new HttpError(409, 'DELETED', 'This expense was deleted');
  if (!canEdit(expense, role, me.id)) throw forbidden('Only whoever added this expense, or the trip owner, can add its receipt');
  await rateLimit(db, `receipt:user:${me.id}`, 60, 60 * 60);
  const declared = Number(c.req.header('content-length') ?? 0);
  if (declared > RECEIPT_MAX_BYTES) {
    c.header('Connection', 'close'); // body left unread (B6)
    throw new HttpError(413, 'TOO_LARGE', 'That photo is too big');
  }
  const buf = new Uint8Array(await c.req.arrayBuffer());
  if (buf.length === 0) throw new HttpError(400, 'VALIDATION', 'No photo received');
  if (buf.length > RECEIPT_MAX_BYTES) throw new HttpError(413, 'TOO_LARGE', 'That photo is too big');
  const type = sniffImage(buf);
  if (!type) throw new HttpError(415, 'UNSUPPORTED', 'Photos must be JPEG or WebP');

  await db.transaction(async (tx) => {
    await tx
      .insert(expenseReceipts)
      .values({ expenseId: id, image: Buffer.from(buf), type, size: buf.length, uploadedBy: me.id })
      .onConflictDoUpdate({ target: expenseReceipts.expenseId, set: { image: Buffer.from(buf), type, size: buf.length, uploadedBy: me.id, createdAt: new Date() } });
    // updated_at (not version) changes, so lists refresh without clashing with edits in progress.
    await tx
      .update(expenses)
      .set({ receiptVersion: sql`coalesce(${expenses.receiptVersion}, 0) + 1`, updatedAt: new Date() })
      .where(eq(expenses.id, id));
  });
  const [e] = await loadExpenses(db, { ids: [id], includeDeleted: true });
  return c.json(e!);
});

expenseRoutes.delete('/:id/receipt', async (c) => {
  const me = currentUser(c);
  const db = c.var.db;
  const id = uuidParam(c, 'id');
  const { expense, role } = await expenseForMember(db, id, me.id);
  if (!canEdit(expense, role, me.id)) throw forbidden('Only whoever added this expense, or the trip owner, can remove its receipt');
  await db.transaction(async (tx) => {
    await tx.delete(expenseReceipts).where(eq(expenseReceipts.expenseId, id));
    await tx.update(expenses).set({ receiptVersion: null, updatedAt: new Date() }).where(eq(expenses.id, id));
  });
  const [e] = await loadExpenses(db, { ids: [id], includeDeleted: true });
  return c.json(e!);
});

/** GET /expenses/:id/receipt?v=N — anyone who can see the expense. The URL changes with the photo. */
expenseRoutes.get('/:id/receipt', async (c) => {
  const db = c.var.db;
  const id = uuidParam(c, 'id');
  await expenseForViewer(db, id, currentUser(c));
  const [r] = await db.select({ image: expenseReceipts.image, type: expenseReceipts.type }).from(expenseReceipts).where(eq(expenseReceipts.expenseId, id));
  if (!r) throw notFound('No receipt');
  return c.body(new Uint8Array(r.image), 200, {
    'Content-Type': r.type,
    'Cache-Control': 'private, no-store',
    'Content-Disposition': 'inline',
  });
});

const pages=schema.receiptPages;
expenseRoutes.get('/:id/pages',async c=>{
 const id=uuidParam(c,'id');
 await expenseForViewer(c.var.db,id,currentUser(c));
 return c.json((await c.var.db.select({page:pages.page}).from(pages).where(eq(pages.expenseId,id))).map(p=>p.page).sort());
});
expenseRoutes.on(['GET','PUT','DELETE'],'/:id/receipt/:page',async c=>{
 const me=currentUser(c),db=c.var.db,id=uuidParam(c,'id'),page=Number(c.req.param('page'));
 if(!Number.isInteger(page)||page<2||page>5)throw notFound();
 const where=and(eq(pages.expenseId,id),eq(pages.page,page));
 if(c.req.method==='GET'){
   await expenseForViewer(db,id,me);
   const [row]=await db.select().from(pages).where(where);
   if(!row)throw notFound();
   return c.body(new Uint8Array(row.image),200,{'Content-Type':row.mime,'Cache-Control':'private, no-store'});
 }
 const {expense,role}=await expenseForMember(db,id,me.id);
 if(!canEdit(expense,role,me.id)||expense.deletedAt)throw forbidden();
 if(c.req.method==='DELETE'){
   await db.delete(pages).where(where);
   return c.json({ok:true});
 }
 if(!me.supporter.active&&!await activeSupporter(db,(await membership(db,expense.tripId,me.id)).trip.createdBy))throw new HttpError(403,'SUPPORTER_ONLY','Additional receipt pages require Supporter storage.');
 if(!expense.receiptVersion)throw new HttpError(409,'CONFLICT','Attach the first page first.');
 await rateLimit(db,'receipt:user:'+me.id,60,3600);
 const image=Buffer.from(await c.req.arrayBuffer()),mime=sniffImage(image);
 if(!mime||image.length>RECEIPT_MAX_BYTES)throw new HttpError(400,'VALIDATION','Use a JPEG or WebP up to 300 KB.');
 const [saved]=await db.insert(pages).values({expenseId:id,page,image,mime}).onConflictDoNothing().returning({page:pages.page});
 if(!saved)throw new HttpError(409,'CONFLICT','Page already attached. Refresh the expense.');
 return c.json({page});
});

async function insertLedger(tx:Db,t:TripRow,actor:string,input:z.output<typeof CreateExpenseRequest>,rate:RateDecision,payloadHash:string,members:string[]){
 const tripId=t.id,{clientId,...fields}=input;
      const computed = compute(t, fields, rate, members, seedFrom(clientId));
      await assertDisabledUnaffected(tx as unknown as Db, new Map(), builtNet(computed.built));
      const [row] = await tx
        .insert(expenses)
        .values({
          tripId,
          clientId,
          description: fields.description,
          category: fields.category,
          notes: fields.notes || null,
          originalAmount: computed.built.total,
          originalCurrency: fields.currency,
          baseCurrency: t.baseCurrency,
          exchangeRate: computed.built.rate,
          rateSource: rate.source,
          rateDate: rate.date,
          baseAmount: computed.built.baseTotal,
          splitType: fields.split.type,
          expenseDate: fields.expenseDate,
          createdBy: actor,
          payloadHash,
        })
        .returning({ id: expenses.id });
      await writeLines(tx as unknown as Db, row!.id, computed);
      await addRevision(tx as unknown as Db, row!.id, 1, 'create', actor);
      const board=t.board as TripBoard;
      // Invite a friend: the first expense in a group trip unlocks both people's month.
      await grantReferralReward(tx as unknown as Db, actor, members.length-(board.guests?.length??0));
      return row!.id;
}

const schedules=schema.repeats;
tripExpenseRoutes.get('/:id/repeats',async c=>{
 const trip=uuidParam(c,'id'),user=currentUser(c).id;
 await membership(c.var.db,trip,user);
 const rows=await c.var.db.select().from(schedules).where(and(eq(schedules.userId,user),eq(schedules.tripId,trip)));
 return c.json(rows.map(r=>({id:r.id,title:CreateExpenseRequest.parse(r.request).description,due:r.due,left:r.dates.length,problem:r.problem})));
});
tripExpenseRoutes.on(['DELETE','POST'],'/:id/repeats/:job',async c=>{
 const user=currentUser(c),trip=uuidParam(c,'id'),db=c.var.db;
 await membership(db,trip,user.id);
 const where=and(eq(schedules.tripId,trip),eq(schedules.id,uuidParam(c,'job')),eq(schedules.userId,user.id));
 if(c.req.method==='DELETE')await db.delete(schedules).where(where);
 else{
  if(!user.supporter.active)throw forbidden();
  await db.update(schedules).set({problem:null}).where(where);
 }
 return c.json({ok:true});
});
export const singaporeDay=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Singapore'}).format();
// Never advance a schedule separately from its expense. Another worker may have
// selected the same due date before the trip lock was acquired.
export async function processRepeats(db:Db,fx:Env['Variables']['fx'],today=singaporeDay()){
 const jobs=await db.select().from(schedules).where(and(sql`${schedules.due} <= ${today}`,isNull(schedules.problem))).orderBy(asc(schedules.due)).limit(100);
 for(const j of jobs){
  const where=and(eq(schedules.id,j.id),eq(schedules.due,j.due),isNull(schedules.problem));
  try{
   const {trip}=await membership(db,j.tripId,j.userId);
   const input=CreateExpenseRequest.parse({...j.request as object,clientId:crypto.randomUUID(),expenseDate:j.due});
   const rate=await decideRate(db,fx,trip,input);
   await db.transaction(async tx=>{
    const d=tx as unknown as Db;
    const row=await lockTrip(d,j.tripId);
    const [job]=await tx.select().from(schedules).where(where).for('update');
    if(!job)return;
    await membership(d,j.tripId,j.userId);
    if(!await activeSupporter(d,j.userId))throw forbidden('Supporter access ended.');
    const [source]=await tx.select({deleted:expenses.deletedAt}).from(expenses).where(eq(expenses.id,job.source));
    if(!source||source.deleted)throw new HttpError(409,'CONFLICT','Original expense was deleted.');
    const {clientId,...fields}=input;
    await insertLedger(d,row,j.userId,input,rate,sha256(stableStringify(fields)),await memberIds(d,j.tripId));
    const dates=job.dates.slice(1);
    if(dates.length)await tx.update(schedules).set({dates,due:dates[0]!}).where(where);
    else await tx.delete(schedules).where(where);
   });
  }catch(e){
   if(e instanceof HttpError)await db.update(schedules).set({problem:e.message.slice(0,160)}).where(where);
   else console.warn('Recurring expense deferred until the next run.');
  }
 }
 return jobs.length;
}
