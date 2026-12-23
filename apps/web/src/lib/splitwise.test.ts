import { test, expect } from 'vitest';
import { readSplitwise } from './splitwise.ts';
const members = ['Alice', 'Bob'].map((displayName) => ({ displayName, userId: displayName }));
const header = 'Date,Description,Category,Cost,Currency,Alice,Bob\n';
test('reconstructs single payer and exact shares with quoted names', () => {
  const rows = readSplitwise(header + '2026-12-01,"Lunch, cafe",Food,20.00,SGD,12,-12', members);
  expect(rows[0]?.split).toEqual({
    type: 'exact',
    amounts: [
      { userId: 'Alice', amount: '8.00' },
      { userId: 'Bob', amount: '12.00' },
    ],
  });
  expect(() => readSplitwise(header + '2026-12-01,Dinner,Food,10,SGD,6,-5', members)).toThrow();
  expect(() => readSplitwise(header + '2026-12-01,Dinner,Food,10,SGD,6,-6', members.slice(1))).toThrow();
});
