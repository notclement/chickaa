import { describe, expect, it } from 'vitest';
import { frankfurter, invertLiteral, significantDigits } from '../src/fx/provider.ts';

describe('Frankfurter precision guard (saved-for-later item 6)', () => {
  it('counts significant digits', () => {
    expect(significantDigits('0.0081')).toBe(2);
    expect(significantDigits('0.0080997')).toBe(5);
    expect(significantDigits('123.59')).toBe(5);
    expect(significantDigits('1.29')).toBe(3);
    expect(significantDigits('8.0997e-3')).toBe(5);
    expect(significantDigits('26349')).toBe(5);
  });

  it('inverts exactly with half-up rounding', () => {
    expect(invertLiteral('123.59', 5)).toBe('0.0080913');
    expect(invertLiteral('0.77519', 5)).toBe('1.29');
    expect(invertLiteral('26.349', 5)).toBe('0.037952');
    expect(invertLiteral('8', 3)).toBe('0.125');
    expect(invertLiteral('0.000049892', 5)).toBe('20043');
    expect(invertLiteral('1.2345e2', 5)).toBe('0.0081004'); // 1/123.45 = 0.00810044…
    expect(() => invertLiteral('0', 5)).toThrow();
  });

  const fake = (routes: Record<string, string>) => {
    const seen: string[] = [];
    const f = (async (url: string) => {
      seen.push(url);
      const body = Object.entries(routes).find(([k]) => url.includes(k))?.[1];
      return new Response(body ?? '', { status: body ? 200 : 404 });
    }) as unknown as typeof fetch;
    return { f, seen };
  };

  it('a cut-short rate is replaced by the inverse of the more precise reverse rate', async () => {
    const { f, seen } = fake({
      '/v2/rate/jpy/sgd': '{"date":"2026-11-20","base":"JPY","quote":"SGD","rate":0.0081}',
      '/v2/rate/sgd/jpy': '{"date":"2026-11-20","base":"SGD","quote":"JPY","rate":123.46}',
    });
    const r = await frankfurter(f, 'https://x').getRate('JPY', 'SGD', '2026-11-20');
    expect(r).toEqual({ literal: '0.0080998', date: '2026-11-20' });
    expect(seen.some((u) => u.includes('/v2/rate/sgd/jpy?date=2026-11-20'))).toBe(true);
  });

  it('keeps a precise rate as is (one request), and keeps a short one if the reverse is no better', async () => {
    const a = fake({ '/v2/rate/thb/sgd': '{"date":"2026-11-20","rate":0.038006}' });
    expect((await frankfurter(a.f, 'https://x').getRate('THB', 'SGD', '2026-11-20')).literal).toBe('0.038006');
    expect(a.seen).toHaveLength(1);
    const b = fake({ '/v2/rate/usd/sgd': '{"date":"2026-11-20","rate":1.29}', '/v2/rate/sgd/usd': '{"date":"2026-11-20","rate":0.78}' });
    expect((await frankfurter(b.f, 'https://x').getRate('USD', 'SGD', '2026-11-20')).literal).toBe('1.29');
    const c = fake({ '/v2/rate/usd/sgd': '{"date":"2026-11-20","rate":1.29}', '/v2/rate/sgd/usd': '{"date":"2026-11-19","rate":0.77519}' });
    expect((await frankfurter(c.f, 'https://x').getRate('USD', 'SGD', '2026-11-20')).literal).toBe('1.29'); // different day: not used
  });
});
