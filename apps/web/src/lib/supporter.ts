import type { User } from '@chickaa/contracts';

/** True while someone is a 💛 Supporter (time-limited or lifetime). Safe on old cached profiles. */
export function isSupporter(u: Pick<User, 'supporter'> | null | undefined): boolean {
  return !!u?.supporter?.active;
}

/**
 * Early access: a feature listed here is visible to Supporters straight away and to everyone
 * from `openToAllOn` (YYYY-MM-DD). Add the next new feature here to give Supporters a head start.
 */
export const EARLY_ACCESS: Record<string, { openToAllOn?: string }> = { receiptScan: {} };

export function canUseFeature(name: string, u: Pick<User, 'supporter'> | null | undefined, today = new Date().toISOString().slice(0, 10)): boolean {
  const f = EARLY_ACCESS[name];
  return !f || (!!f.openToAllOn && today >= f.openToAllOn) || isSupporter(u);
}
