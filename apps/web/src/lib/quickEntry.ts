import { isCurrencyCode, type CurrencyCode } from '@chickaa/core';
import { tryParseAmount } from './money.ts';

export function quickEntry(text: string, members: { userId: string; displayName: string }[], base: CurrencyCode) {
  const match = text
    .trim()
    .match(/^(.+?)\s+paid\s+([\d.,]+)(?:\s+([a-z]{3,7}))?\s+for\s+(.+?)(?:\s+split (?:among|between|with) everyone)?$/i);
  if (!match) return;
  const [, who, amount, code, description] = match;
  const names = members.filter((m) => m.displayName.toLowerCase() === who!.toLowerCase());
  const aliases: Record<string, string> = { YEN: 'JPY', BAHT: 'THB', DOLLARS: base, EUROS: 'EUR', RINGGIT: 'MYR' };
  const currency = code ? (aliases[code.toUpperCase()] ?? code.toUpperCase()) : base;
  if (names.length !== 1 || !isCurrencyCode(currency) || !tryParseAmount(amount!, currency)) return;
  return { description: description!, amount: amount!, currency, payer: names[0]!.userId };
}
export function dailyDates(start: string, end: string, frequency = 'daily') {
  if (!end) return [];
  const dates: string[] = [];
  const first = new Date(start + 'T00:00:00Z');
  if (!Number.isFinite(+first) || !/^\d{4}-\d\d-\d\d$/.test(end) || end <= start)
    throw Error('Choose a repeat end after the first expense.');
  for (let i = 1; i <= 91; i++) {
    const d = new Date(first);
    if (frequency === 'monthly') {
      d.setUTCDate(1);
      d.setUTCMonth(first.getUTCMonth() + i + 1, 0);
      d.setUTCDate(Math.min(first.getUTCDate(), d.getUTCDate()));
    } else d.setUTCDate(first.getUTCDate() + i * (frequency === 'weekly' ? 7 : 1));
    const iso = d.toISOString().slice(0, 10);
    if (iso > end) break;
    if (i > 90) throw Error('Choose up to 90 more entries.');
    dates.push(iso);
  }
  if (!dates.length) throw Error('Choose a later end date to include the next repeat.');
  return dates;
}
