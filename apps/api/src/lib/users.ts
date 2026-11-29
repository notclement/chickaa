import type { User } from '@chickaa/contracts';
import { schema, type Db } from '@chickaa/db';
import { and, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import { isUniqueViolation } from './http.ts';
import { randomInt } from 'node:crypto';

/** The user columns every "who am I" response needs. */
export interface UserRow {
  id: string;
  username: string;
  displayName: string;
  avatarVersion: number | null;
  isAdmin: boolean;
  supporterUntil: Date | null;
  supporterLifetime: boolean;
  disabledAt: Date | null;
}

export function supporterOf(u: Pick<UserRow, 'supporterUntil' | 'supporterLifetime'>, now = new Date()): User['supporter'] {
  return {
    active: u.supporterLifetime || (!!u.supporterUntil && u.supporterUntil > now),
    lifetime: u.supporterLifetime,
    until: u.supporterUntil?.toISOString() ?? null,
  };
}

export const publicUser = (u: UserRow): User => ({
  id: u.id,
  username: u.username,
  displayName: u.displayName,
  avatarVersion: u.avatarVersion,
  isAdmin: u.isAdmin,
  supporter: supporterOf(u),
  disabled: !!u.disabledAt,
});

/** No 0/O, 1/I/L: easy to read out loud. */
const ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function newReferralCode(): string {
  let s = '';
  for (let i = 0; i < 8; i++) s += ALPHABET[randomInt(ALPHABET.length)];
  return s;
}

/** Referral months stop stacking beyond this far ahead (keeps fake-account farming pointless). */
export const REFERRAL_CAP_MONTHS = 12;

/** The user's referral code, made on first use. */
export async function ensureReferralCode(db: Db, userId: string): Promise<string> {
  const { users } = schema;
  for (let i = 0; i < 5; i++) {
    const [row] = await db.select({ code: users.referralCode }).from(users).where(eq(users.id, userId));
    if (row?.code) return row.code;
    try {
      await db.update(users).set({ referralCode: newReferralCode() }).where(and(eq(users.id, userId), isNull(users.referralCode)));
    } catch (err) {
      if (!isUniqueViolation(err)) throw err; // code clash: try another
    }
  }
  throw new Error('Could not create a referral code');
}

/**
 * Invite a friend: gives the new person and whoever invited them a month as Supporter, once,
 * when the new person adds their first expense in a trip with at least one other member.
 * Call inside the expense-create transaction. Months stack from whichever is later, now or the
 * current end; the inviter's stop at REFERRAL_CAP_MONTHS ahead; lifetime supporters are untouched.
 */
export async function grantReferralReward(tx: Db, userId: string, tripMemberCount: number): Promise<void> {
  if (tripMemberCount < 2) return;
  const { users } = schema;
  const [claimed] = await tx
    .update(users)
    .set({ referralRewardedAt: sql`now()` })
    .where(and(eq(users.id, userId), isNotNull(users.referredBy), isNull(users.referralRewardedAt)))
    .returning({ referredBy: users.referredBy });
  if (!claimed?.referredBy) return;
  const plusMonth = (cap: boolean) =>
    cap
      ? sql`least(greatest(coalesce(${users.supporterUntil}, now()), now()) + interval '1 month', now() + ${sql.raw(`interval '${REFERRAL_CAP_MONTHS} months'`)})`
      : sql`greatest(coalesce(${users.supporterUntil}, now()), now()) + interval '1 month'`;
  await tx.update(users).set({ supporterUntil: plusMonth(false) }).where(and(eq(users.id, userId), eq(users.supporterLifetime, false)));
  await tx
    .update(users)
    .set({ supporterUntil: plusMonth(true) })
    .where(and(eq(users.id, claimed.referredBy), eq(users.supporterLifetime, false)));
}
