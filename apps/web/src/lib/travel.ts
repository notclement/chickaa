import { parseRate, rateToString } from '@chickaa/core';

export function cardRate(rate: string, fee: string) {
  if (!/^\d{1,2}(?:\.\d{1,2})?$/.test(fee)) return;
  const [whole, decimal = ''] = fee.split('.');
  const bp = BigInt(whole!) * 100n + BigInt(decimal.padEnd(2, '0'));
  const { num, scale } = parseRate(rate);
  return rateToString({ num: (num * (10000n + bp) * 10n ** BigInt(12 - scale) + 5000n) / 10000n, scale: 12 });
}
export function outlook(total: bigint, budget: bigint | undefined, start: string | null, end: string | null, today: string) {
  if (!start || !end || start > end) return;
  const days = (a: string, b: string) => BigInt(1 + (Date.parse(b) - Date.parse(a)) / 86400000);
  const length = days(start, end),
    elapsed = today < start ? 0n : today > end ? length : days(start, today);
  const left = today > end ? 0n : today < start ? length : days(today, end);
  return {
    target: budget && budget > total && left ? (budget - total) / left : 0n,
    forecast: elapsed ? (total * length) / elapsed : null,
    left,
  };
}
