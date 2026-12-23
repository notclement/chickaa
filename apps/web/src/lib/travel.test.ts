import { test, expect } from 'vitest';
import { outlook, cardRate } from './travel.ts';
import { personalQr } from '../components/PaymentTools.tsx';
import { payNowAmount, isValidPayNowPayload } from '@chickaa/core';
test('daily pace, budget and currency fees use integer math', () => {
  expect(outlook(2000n, 10000n, '2026-01-01', '2026-01-05', '2026-01-02')).toEqual({ target: 2000n, forecast: 5000n, left: 4n });
  expect(outlook(2000n, 1000n, '2026-01-01', '2026-01-05', '2026-01-06')?.target).toBe(0n);
  expect(cardRate('0.0375', '3.25')).toBe('0.03871875');
  expect(cardRate('0.0375', '-1')).toBeUndefined();
});
test('local PayNow payload includes exact cents', () => {
  const qr = personalQr('90000000', '20.05');
  expect(isValidPayNowPayload(qr)).toBe(true);
  expect(payNowAmount(qr)).toBe('20.05');
  expect(() => personalQr('999', '1.20')).toThrow();
});
import {exhaustion} from './travel.ts';
test('budget exhaustion only projects within the trip',()=>{
 expect(exhaustion(40n,100n,'2026-01-01','2026-01-08','2026-01-02')).toBe('2026-01-05');
 expect(exhaustion(1n,100n,'2026-01-01','2026-01-08','2026-01-02')).toBeUndefined();
});
