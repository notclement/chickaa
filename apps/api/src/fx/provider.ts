/**
 * Exchange-rate provider: Frankfurter (free, no API key, central-bank reference rates).
 * Rates are read from the raw JSON text so they never pass through a float.
 */
export interface ProviderRate {
  /** Numeric literal exactly as the provider wrote it, e.g. "0.037512" or "8.45e-5". */
  literal: string;
  /** Date the rate was published (weekends/holidays fall back to the previous business day). */
  date: string;
}

export interface FxProvider {
  name: string;
  getRate(from: string, to: string, date: string): Promise<ProviderRate>;
}

export class FxUnavailableError extends Error {}

const NUM = '(-?\\d+(?:\\.\\d+)?(?:[eE][+-]?\\d+)?)';

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Significant digits written in a numeric literal ("0.0081" → 2, "1.29" → 3, "8.0997e-3" → 5). */
export function significantDigits(literal: string): number {
  const mantissa = literal.replace(/^-/, '').split(/[eE]/)[0]!;
  const digits = mantissa.replace('.', '').replace(/^0+/, '');
  return digits.length;
}

/**
 * 1 / literal, rounded half-up to `sig` significant digits, as a plain decimal string.
 * Exact integer maths (no floats).
 */
export function invertLiteral(literal: string, sig: number): string {
  const [m, e] = literal.split(/[eE]/) as [string, string | undefined];
  const [int, frac = ''] = m!.split('.');
  const num = BigInt((int! + frac).replace(/^0+(?=\d)/, '') || '0');
  if (num === 0n) throw new RangeError('invertLiteral: zero');
  // literal = num · 10^-(frac.length - e)
  const scale = frac.length - Number(e ?? 0); // value = num / 10^scale
  // 1/value = 10^scale / num. Compute with enough extra digits, then round to `sig` significant.
  const extra = sig + num.toString().length + 2;
  const q = (10n ** BigInt(extra) * (scale >= 0 ? 10n ** BigInt(scale) : 1n)) / (num * (scale < 0 ? 10n ** BigInt(-scale) : 1n));
  // q = 1/value · 10^extra
  const qs = q.toString();
  const drop = qs.length - sig;
  const kept = drop > 0 ? (q + 5n * 10n ** BigInt(drop - 1)) / 10n ** BigInt(drop) : q;
  const exp = drop > 0 ? drop - extra : -extra; // value = kept · 10^exp
  // Render kept · 10^exp as a decimal string.
  let s = kept.toString();
  if (exp >= 0) return s + '0'.repeat(exp);
  const point = s.length + exp;
  s = point > 0 ? `${s.slice(0, point)}.${s.slice(point)}` : `0.${'0'.repeat(-point)}${s}`;
  return s.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
}

/** Rates written with fewer digits than this get a cross-check against the reverse rate. */
const MIN_SIGNIFICANT = 5;

export function frankfurter(fetchImpl: typeof fetch = fetch, base = 'https://api.frankfurter.dev'): FxProvider {
  async function get(url: string): Promise<string | null> {
    try {
      const res = await fetchImpl(url, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(8000) });
      if (!res.ok) return null;
      return await res.text();
    } catch {
      return null;
    }
  }

  return {
    name: 'Frankfurter',
    async getRate(from, to, date) {
      const latest = date >= today();
      const f = from.toLowerCase();
      const t = to.toLowerCase();

      // v2: GET /v2/rate/{from}/{to}?date=YYYY-MM-DD
      const v2 = await get(`${base}/v2/rate/${f}/${t}${latest ? '' : `?date=${date}`}`);
      const v2Rate = v2 && new RegExp(`"rate"\\s*:\\s*${NUM}`).exec(v2)?.[1];
      if (v2 && v2Rate) {
        const d = /"date"\s*:\s*"(\d{4}-\d{2}-\d{2})"/.exec(v2)?.[1];
        const published = d ?? (latest ? today() : date);
        // Sometimes a rate comes back cut short (JPY→SGD "0.0081" instead of 0.0080997). If the
        // reverse rate for the same day has more digits, use its inverse instead.
        const sig = significantDigits(v2Rate);
        if (sig < MIN_SIGNIFICANT) {
          const rev = await get(`${base}/v2/rate/${t}/${f}?date=${published}`);
          const revRate = rev && new RegExp(`"rate"\\s*:\\s*${NUM}`).exec(rev)?.[1];
          const revDate = rev && /"date"\s*:\s*"(\d{4}-\d{2}-\d{2})"/.exec(rev)?.[1];
          if (revRate && revDate === published && /[1-9]/.test(revRate.split(/[eE]/)[0]!)) {
            const revSig = significantDigits(revRate);
            if (revSig > sig) return { literal: invertLiteral(revRate, revSig), date: published };
          }
        }
        return { literal: v2Rate, date: published };
      }

      // v1 (ECB currencies): GET /v1/{date|latest}?base=FROM&symbols=TO
      const v1 = await get(`${base}/v1/${latest ? 'latest' : date}?base=${from}&symbols=${to}`);
      const v1Rate = v1 && new RegExp(`"${to}"\\s*:\\s*${NUM}`).exec(v1)?.[1];
      if (v1 && v1Rate) {
        const d = /"date"\s*:\s*"(\d{4}-\d{2}-\d{2})"/.exec(v1)?.[1];
        return { literal: v1Rate, date: d ?? date };
      }

      throw new FxUnavailableError(`No rate for ${from}→${to} on ${date}`);
    },
  };
}
