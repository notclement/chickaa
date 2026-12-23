import Papa from 'papaparse';
import { formatAmount, isCurrencyCode, parseAmount } from '@chickaa/core';
export type Draft = { description: string; date: string; currency: string; amount: string };
export function bankRows(text: string, base: string): Draft[] {
  const csv = Papa.parse<string[]>(text, { delimiter: ',', skipEmptyLines: 'greedy' });
  const [head, ...rows] = csv.data;
  const h = head?.map((k) => k.trim().toLowerCase()) ?? [];
  const col = (...keys: string[]) => h.findIndex((k) => keys.includes(k));
  const date = col('date', 'transaction date', 'posting date'),
    desc = col('description', 'merchant', 'details'),
    debit = col('debit', 'withdrawal'),
    amount = col('amount'),
    cur = col('currency');
  if (csv.errors.length || date < 0 || desc < 0 || Math.max(amount, debit) < 0 || rows.length > 2000)
    throw Error('Use Date, Description, Debit or Amount, and optional Currency. Limit 2,000 rows.');
  const out: Draft[] = [];
  for (const [i, row] of rows.entries()) {
    const value = (n: number) => row[n]?.trim() ?? '';
    const v = value(debit >= 0 ? debit : amount);
    if (!v || /^0(\.0+)?$/.test(v) || (debit < 0 && !v.startsWith('-'))) continue;
    const currency = value(cur).toUpperCase() || base,
      description = value(desc),
      d = value(date);
    if (
      !isCurrencyCode(currency) ||
      !description ||
      description.length > 80 ||
      !/^\d{4}-\d\d-\d\d$/.test(d) ||
      !Number.isFinite(Date.parse(d)) ||
      new Date(d).toISOString().slice(0, 10) !== d ||
      !/^-?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(v)
    )
      throw Error('Check date, description, currency and amount on row ' + (i + 2));
    const n = parseAmount(v.replace(/^-|,/g, ''), currency);
    if (n > 0n) out.push({ description, date: d, currency, amount: formatAmount(n, currency).replaceAll(',', '') });
  }
  if (!out.length || out.length > 100) throw Error('Select 1 to 100 debits. Use positive Debit or negative Amount.');
  return out;
}
export function fingerprint(d: Draft) {
  if (!isCurrencyCode(d.currency)) return '';
  try {
    return [d.date, d.description.trim().toLowerCase(), d.currency, parseAmount(d.amount, d.currency)].join('|');
  } catch {
    return '';
  }
}
