import { expect, test } from 'vitest';
import { splitItems } from './items.ts';
const item = (amount: string, people: string[], discount = false) => ({ name: 'Food', quantity: '1', amount, people, discount });
const members = ['A', 'B', 'C'];
test('allocates tax and service proportionally to the cent', () => {
  const r = splitItems([item('40', ['A']), item('30', ['B']), item('30', ['B', 'C'])], members, ['9.90', '10', '', ''], 'SGD', 0);
  expect(r?.parts).toEqual([4796n, 5396n, 1798n]);
});
test('combines quantities, individual and shared discounts', () => {
  const r = splitItems([{ ...item('100', members), quantity: '3' }, item('10', ['A'], true)], members, ['', '', '10', '30'], 'JPY', 1);
  expect(r?.total).toBe(270n);
  expect(r?.parts.reduce((a, b) => a + b)).toBe(270n);
  expect(splitItems([item('10', [])], members, [], 'SGD', 1)).toBeUndefined();
  expect(splitItems([item('10', members, true)], members, [], 'SGD', 1)).toBeUndefined();
});
