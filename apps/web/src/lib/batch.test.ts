import { test, expect } from 'vitest';
import { bankRows, fingerprint } from './batch.ts';
import { dailyDates } from './quickEntry.ts';
test('review only outgoing bank entries, keep precision and omit unrelated columns', () => {
  const rows = bankRows(
    'Date,Merchant,Amount,Currency,Account\n2026-01-01,Tea,-10,SGD,private\n2026-01-02,Refund,10,SGD,private',
    'JPY',
  );
  expect(rows).toEqual([{ date: '2026-01-01', description: 'Tea', amount: '10.00', currency: 'SGD' }]);
  expect(fingerprint(rows[0]!)).toEqual(fingerprint({ ...rows[0]!, amount: '10', description: ' tea ' }));
  expect(() => bankRows('Date,Details,Debit\n2026-02-30,Tea,2', 'SGD')).toThrow();
});
test('recurrence anchors to the original day after leap February', () => {
  expect(dailyDates('2028-01-31', '2028-03-31', 'monthly')).toEqual(['2028-02-29', '2028-03-31']);
  expect(dailyDates('2026-12-27', '2027-01-03', 'weekly')).toEqual(['2027-01-03']);
});
