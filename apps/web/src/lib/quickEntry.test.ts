import { expect, test } from 'vitest';
import { quickEntry, dailyDates } from './quickEntry.ts';
import { parseReceipt } from './receipt.ts';
test('interprets unambiguous amounts and names only', () => {
  const m = { displayName: 'Clement', userId: 'abc' };
  expect(quickEntry('Clement paid 3500 yen for dinner split among everyone', [m], 'SGD')).toEqual({
    payer: 'abc',
    amount: '3500',
    currency: 'JPY',
    description: 'dinner',
  });
  expect(quickEntry('Clement paid 55 for dinner', [m, m], 'SGD')).toBeUndefined();
  expect(dailyDates('2028-02-28', '2028-03-01')).toEqual(['2028-02-29', '2028-03-01']);
  expect(() => dailyDates('2025-01-01', '2026-01-01')).toThrow();
});
test('separates merchant and scanned fees', () => {
  expect(parseReceipt('Merchant: Cafe Sun\nTea 10.00\nGST 0.99\nSvc 1.00\nTotal SGD 11.99', 'SGD')).toMatchObject({
    description: 'Cafe Sun',
    fees: ['0.99', '1.00', '', ''],
  });
});
