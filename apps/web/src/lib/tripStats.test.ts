import type { Expense } from '@chickaa/contracts';
import { describe, expect, it } from 'vitest';
import { csvCell, percentOf, plainAmount, toCsv, tripStats } from './tripStats.ts';

const ex = (o: Partial<Expense> & { id: string; baseAmount: string }): Expense =>
  ({
    tripId: 't',
    clientId: o.id,
    description: o.id,
    category: 'food',
    notes: null,
    receiptVersion: null,
    expenseDate: '2027-03-01',
    currency: 'SGD',
    amount: o.baseAmount,
    baseCurrency: 'SGD',
    rate: '1',
    rateSource: 'same_currency',
    rateDate: null,
    splitType: 'equal',
    payers: [],
    splits: [],
    createdBy: 'a',
    version: 1,
    deleted: false,
    createdAt: '',
    updatedAt: '',
    ...o,
  }) as unknown as Expense;

describe('tripStats', () => {
  it('totals by category, person and day; finds the biggest and busiest', () => {
    const s = tripStats(
      [
        ex({ id: 'e1', baseAmount: '3000', category: 'food', payers: [{ userId: 'a', amount: '3000', baseAmount: '3000' }], splits: [{ userId: 'a', amount: '1500', baseAmount: '1500', percentBp: null, shares: null }, { userId: 'b', amount: '1500', baseAmount: '1500', percentBp: null, shares: null }] }),
        ex({ id: 'e2', baseAmount: '1000', category: 'transport', expenseDate: '2027-03-02', currency: 'THB', payers: [{ userId: 'b', amount: '27', baseAmount: '1000' }], splits: [{ userId: 'b', amount: '27', baseAmount: '1000', percentBp: null, shares: null }] }),
        ex({ id: 'e3', baseAmount: '500', category: 'food', expenseDate: '2027-03-02' }),
      ],
      ['a', 'b'],
    );
    expect(s.total).toBe(4500n);
    expect(s.count).toBe(3);
    expect(s.days).toBe(2);
    expect(s.byCategory).toEqual([
      { category: 'food', total: 3500n, count: 2 },
      { category: 'transport', total: 1000n, count: 1 },
    ]);
    expect(s.byPerson).toEqual([
      { userId: 'a', paid: 3000n, share: 1500n },
      { userId: 'b', paid: 1000n, share: 2500n },
    ]);
    expect(s.biggest?.id).toBe('e1');
    expect(s.busiestDay).toEqual({ date: '2027-03-01', total: 3000n });
    expect(s.byCurrency.map((c) => c.currency)).toEqual(['SGD', 'THB']);
  });

  it('percentages, plain amounts and safe CSV', () => {
    expect(percentOf(1n, 3n)).toBe(33.3);
    expect(percentOf(5n, 0n)).toBe(0);
    expect(plainAmount('123456', 'SGD')).toBe('1234.56');
    expect(plainAmount('1500', 'JPY')).toBe('1500');
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell('-12.50')).toBe('-12.50');
    expect(toCsv([['a', 'b'], ['陈', '1']])).toBe('﻿a,b\r\n陈,1\r\n');
  });
});
