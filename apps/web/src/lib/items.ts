import { allocate, type CurrencyCode } from '@chickaa/core';
import { tryParseAmount } from './money.ts';

export type Item = { name: string; amount: string; quantity: string; people: string[]; discount: boolean };
export function splitItems(rows: Item[], members: string[], adjustments: string[], currency: CurrencyCode, seed: number) {
  const weights = members.map(() => 0n);
  if (!rows.length) return;
  for (const [i, row] of rows.entries()) {
    const unit = tryParseAmount(row.amount, currency);
    const included = members.map((id) => (row.people.includes(id) ? 1n : 0n));
    if (!unit || !included.includes(1n) || !/^[1-9]\d{0,3}$/.test(row.quantity)) return;
    const shares = allocate(unit * BigInt(row.quantity), included, seed + i);
    shares.forEach((part, j) => (weights[j] = weights[j]! + (row.discount ? -part : part)));
  }
  if (weights.some((n) => n < 0n)) return;
  const subtotal = weights.reduce((a, b) => a + b, 0n);
  if (!subtotal) return;
  let total = subtotal;
  for (const [i, input] of adjustments.entries()) {
    if (!input.trim()) continue;
    const n = tryParseAmount(input, currency);
    if (n === null || n < 0n) return;
    total += i === 3 ? -n : n;
  }
  if (total <= 0n) return;
  return { subtotal, total, parts: allocate(total, weights, seed) };
}
