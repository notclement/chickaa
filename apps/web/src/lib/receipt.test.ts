import { expect, test } from 'vitest';
import { parseReceipt } from './receipt.ts';
test('separates final total and charges from cash and change', () => {
  const r = parseReceipt(
    'Cafe Sunset\n23/12/2026\nDinner 100.00\nSubtotal 100.00\nService 10.00\nGST 9.90\nGrand total SGD 119.90\nCash 150.00\nChange 30.10',
    'THB',
  );
  expect(r).toMatchObject({
    description: 'Cafe Sunset',
    amount: '119.90',
    currency: 'SGD',
    date: '2026-12-23',
    lines: [{ name: 'Dinner', amount: '100.00' }],
  });
  expect(r.charges).toHaveLength(2);
});
test('leaves uncertain fields for review', () => {
  const r = parseReceipt('03/04/2026\nTotal $12.30\nTotal $20.30', 'SGD');
  expect([r.date, r.currency, r.amount]).toEqual([undefined, undefined, undefined]);
  for (const row of ['Refund total 12.00', 'Subtotal 12.00', 'Total -12.00']) expect(parseReceipt(row, 'SGD').amount).toBeUndefined();
  expect(parseReceipt('合计 JPY 1,200', 'SGD').amount).toBe('1200');
  expect(parseReceipt('TOTAL US$34.50', 'SGD').currency).toBe('USD');
  expect(parseReceipt('TOTAL EUR 1.234,56', 'SGD').amount).toBe('1234.56');
});

test('keeps merchant names containing tel or tax and leaves unknown currencies blank', () => {
  for (const name of ['Hotel West', 'Taxi Central']) {
    expect(parseReceipt(name+'\nLunch 12.00\nTotal SGD 12.00','SGD').description).toBe(name);
  }
  expect(parseReceipt('上 海 餐 厅\n合 计 CNY 30.00','SGD')).toMatchObject({description:'上海餐厅',amount:'30.00'});
  expect(parseReceipt('Grand total GPY 4735','SGD').amount).toBeUndefined();
});
