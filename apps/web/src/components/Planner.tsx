import { useState } from 'react';
import type { Expense, TripDetail } from '@chickaa/contracts';
import { convert, isCurrencyCode, parseRate } from '@chickaa/core';
import { useMe } from '../auth/AuthContext.tsx';
import { money, todayLocal, tryParseAmount } from '../lib/money.ts';
import { Button, TextField, SelectField, Card } from '../ui/index.tsx';
type Plan = {
  goal: string;
  saved: string;
  country: string;
  items: { name: string; done: boolean }[];
  rates: Record<string, string>;
};
export const planKey = (user: string, trip: string) => 'chickaa.user.plan.' + user + '.' + trip;
export function loadPlan(key: string): Plan {
  try {
    const p = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (p) return p;
  } catch {}
  return { goal: '', saved: '', country: '', items: [], rates: {} };
}
export function Planner({ trip, list }: { trip: TripDetail; list: Expense[] }) {
  const key = planKey(useMe().id, trip.id),
    base = trip.baseCurrency;
  const [p, set] = useState(() => loadPlan(key)),
    [item, type] = useState(''),
    [msg, say] = useState('');
  const codes = [...new Set(list.map((e) => e.currency).filter((c) => c !== base))];
  const [choice, select] = useState(''),
    cur = choice || codes[0] || '';
  function update(change: Partial<Plan>) {
    const next = { ...p, ...change };
    try {
      localStorage.setItem(key, JSON.stringify(next));
      set(next);
      say('Saved on this device.');
    } catch {
      say('Storage unavailable.');
    }
  }
  if (!isCurrencyCode(base)) return null;
  const goal = tryParseAmount(p.goal, base),
    saved = tryParseAmount(p.saved, base);
  const days = trip.startDate ? (Date.parse(trip.startDate) - Date.parse(todayLocal())) / 86400000 : 0;
  let delta: bigint | undefined;
  if (isCurrencyCode(cur) && p.rates[cur])
    try {
      const rate = parseRate(p.rates[cur]!);
      delta = list
        .filter((e) => e.currency === cur)
        .reduce((s, e) => s + convert(BigInt(e.amount), cur, base, rate) - BigInt(e.baseAmount), 0n);
    } catch {}
  return (
    <Card>
      <details className="space-y-3 text-sm">
        <summary className="cursor-pointer text-base font-bold">
          My trip planner{days > 0 ? ' · ' + days + ' days to go' : ''}
        </summary>
        <p>Private to this device. Logging out clears these settings. Find the shared itinerary in Group tools.</p>
        <TextField
          label="Default country for annual report"
          value={p.country}
          maxLength={60}
          onChange={(e) => update({ country: e.target.value })}
        />
        <TextField
          label={'Savings goal · ' + base}
          inputMode="decimal"
          value={p.goal}
          onChange={(e) => update({ goal: e.target.value })}
        />
        <TextField
          label={'Already saved · ' + base}
          inputMode="decimal"
          value={p.saved}
          onChange={(e) => update({ saved: e.target.value })}
        />
        {goal && (!p.saved || saved !== null) ? (
          <>
            <progress className="w-full" value={Number(saved ?? 0n)} max={Number(goal)} />
            <p>
              {(saved ?? 0n) >= goal
                ? 'Goal reached'
                : money(goal - (saved ?? 0n), base) +
                  ' to go' +
                  (days > 0
                    ? ' · save ' + money((goal - (saved ?? 0n) + BigInt(days) - 1n) / BigInt(days), base) + ' per day'
                    : '')}
            </p>
          </>
        ) : p.goal ? (
          <p>Check both amounts.</p>
        ) : null}
        <h3 className="font-bold">
          Packing · {p.items.filter((i) => i.done).length}/{p.items.length}
        </h3>
        {p.items.map((it, i) => (
          <div key={i} className="flex items-center">
            <label className="flex-1 break-words">
              <input
                type="checkbox"
                checked={it.done}
                onChange={() => update({ items: p.items.map((x, j) => (i === j ? { ...x, done: !x.done } : x)) })}
              />{' '}
              {it.name}
            </label>
            <Button variant="ghost" onClick={() => update({ items: p.items.filter((_, j) => i !== j) })}>
              Remove
            </Button>
          </div>
        ))}
        <TextField label="Packing item" value={item} maxLength={60} onChange={(e) => type(e.target.value)} />
        <Button
          variant="secondary"
          disabled={!item.trim()}
          onClick={() => {
            update({ items: [...p.items, { name: item.trim(), done: false }] });
            type('');
          }}
        >
          Add to checklist
        </Button>
        {!!codes.length && (
          <>
            <h3 className="font-bold">Exchange gain or loss</h3>
            <p>
              Compare the group’s recorded costs to a reference rate you choose. Positive means you spent less than the reference.
            </p>
            <SelectField label="Foreign currency" value={cur} onChange={(e) => select(e.target.value)}>
              {codes.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </SelectField>
            <TextField
              label={'Reference · ' + base + ' per ' + cur}
              inputMode="decimal"
              value={p.rates[cur] ?? ''}
              onChange={(e) => update({ rates: { ...p.rates, [cur]: e.target.value } })}
            />
            <p>{delta === undefined ? 'Enter a positive rate.' : money(delta, base, { signed: true }) + ' vs reference'}</p>
          </>
        )}
        <p role="status">{msg}</p>
      </details>
    </Card>
  );
}
