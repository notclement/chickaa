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
export function dailyDates(start: string, end: string) {
  if (!end) return [];
  const dates: string[] = [];
  const d = new Date(start + 'T00:00:00Z');
  while (d.toISOString().slice(0, 10) < end) {
    d.setUTCDate(d.getUTCDate() + 1);
    dates.push(d.toISOString().slice(0, 10));
    if (dates.length > 90) throw Error('Repeat for up to 90 more days.');
  }
  if (!dates.length) throw Error('Choose a repeat end after the first expense.');
  return dates;
}
