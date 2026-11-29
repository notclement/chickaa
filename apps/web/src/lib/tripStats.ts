import type { BalanceRow, Expense, ExpenseCategory } from '@chickaa/contracts';
import { formatAmount, isCurrencyCode } from '@chickaa/core';

/** Numbers for the trip recap and the printable summary: all worked out on the phone. */
export interface TripStats {
  total: bigint;
  count: number;
  days: number;
  byCategory: { category: ExpenseCategory; total: bigint; count: number }[];
  byPerson: { userId: string; paid: bigint; share: bigint }[];
  byDay: { date: string; total: bigint }[];
  byCurrency: { currency: string; count: number }[];
  biggest: Expense | null;
  busiestDay: { date: string; total: bigint } | null;
}

export function tripStats(expenses: Expense[], memberIds: string[]): TripStats {
  const cat = new Map<ExpenseCategory, { total: bigint; count: number }>();
  const person = new Map<string, { paid: bigint; share: bigint }>(memberIds.map((id) => [id, { paid: 0n, share: 0n }]));
  const day = new Map<string, bigint>();
  const cur = new Map<string, number>();
  let total = 0n;
  let biggest: Expense | null = null;
  for (const e of expenses) {
    const base = BigInt(e.baseAmount);
    total += base;
    const c = cat.get(e.category) ?? { total: 0n, count: 0 };
    cat.set(e.category, { total: c.total + base, count: c.count + 1 });
    day.set(e.expenseDate, (day.get(e.expenseDate) ?? 0n) + base);
    cur.set(e.currency, (cur.get(e.currency) ?? 0) + 1);
    for (const p of e.payers) {
      const x = person.get(p.userId) ?? { paid: 0n, share: 0n };
      person.set(p.userId, { ...x, paid: x.paid + BigInt(p.baseAmount) });
    }
    for (const s of e.splits) {
      const x = person.get(s.userId) ?? { paid: 0n, share: 0n };
      person.set(s.userId, { ...x, share: x.share + BigInt(s.baseAmount) });
    }
    if (!biggest || base > BigInt(biggest.baseAmount)) biggest = e;
  }
  const byDay = [...day].map(([date, t]) => ({ date, total: t })).sort((a, b) => (a.date < b.date ? -1 : 1));
  const busiestDay = byDay.reduce<{ date: string; total: bigint } | null>((m, d) => (!m || d.total > m.total ? d : m), null);
  const desc = (a: bigint, b: bigint) => (a > b ? -1 : a < b ? 1 : 0);
  return {
    total,
    count: expenses.length,
    days: byDay.length,
    byCategory: [...cat].map(([category, v]) => ({ category, ...v })).sort((a, b) => desc(a.total, b.total)),
    byPerson: [...person].map(([userId, v]) => ({ userId, ...v })).sort((a, b) => desc(a.paid, b.paid)),
    byDay,
    byCurrency: [...cur].map(([currency, count]) => ({ currency, count })).sort((a, b) => b.count - a.count),
    biggest,
    busiestDay,
  };
}

/** Share of a total as a whole percentage (for bar widths and labels). */
export function percentOf(part: bigint, whole: bigint): number {
  if (whole <= 0n) return 0;
  return Number((part * 1000n) / whole) / 10;
}

/** Plain number for spreadsheets ("12.50", "1500"), no currency symbol. */
export function plainAmount(minor: bigint | string, currency: string): string {
  const v = typeof minor === 'string' ? BigInt(minor) : minor;
  return isCurrencyCode(currency) ? formatAmount(v, currency).replace(/,/g, '') : v.toString();
}

/** One CSV cell: quoted when needed, and safe against spreadsheet formula injection. */
export function csvCell(value: string): string {
  const v = /^[=+\-@\t\r]/.test(value) && !/^-?\d/.test(value) ? `'${value}` : value;
  return /[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
}

export function toCsv(rows: string[][]): string {
  // BOM so Excel reads Chinese and other non-English names correctly.
  return `﻿${rows.map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`;
}

/** Balances as CSV-ready rows (paid, share, payments, net). */
export function balanceRows(b: BalanceRow[], nameOf: (id: string) => string, currency: string): string[][] {
  return [
    ['Person', `Paid (${currency})`, `Share (${currency})`, 'Payments sent', 'Payments received', `Net (${currency})`],
    ...b.map((r) => [
      nameOf(r.userId),
      plainAmount(r.paid, currency),
      plainAmount(r.share, currency),
      plainAmount(r.transfersOut, currency),
      plainAmount(r.transfersIn, currency),
      plainAmount(r.net, currency),
    ]),
  ];
}
