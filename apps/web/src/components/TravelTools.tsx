import { tr } from '../lib/language.ts';
import type { TripDetail, Expense, TripSummary, ExpenseListResponse } from '@chickaa/contracts';
import { CURRENCY_CODES, isCurrencyCode } from '@chickaa/core';
import { useState } from 'react';
import { useMe } from '../auth/AuthContext.tsx';
import { errorMessage, api } from '../api/client.ts';
import { Button, Card, SelectField, TextField } from '../ui/index.tsx';
import { money, todayLocal, tryParseAmount } from '../lib/money.ts';
import { loadPlan, planKey } from './Planner.tsx';
import type { TripBoard } from '@chickaa/contracts';
import { CATEGORY } from '../lib/categories.ts';
import { cardRate, outlook, exhaustion } from '../lib/travel.ts';

export function Markup({ rate, apply }: { rate: string; apply: (v: string) => void }) {
  const [fee, setFee] = useState('');
  const effective = cardRate(rate, fee);
  return (
    <details>
      <summary className="cursor-pointer py-3 text-sm font-semibold">{tr('Card fee or FX markup')}</summary>
      <TextField
        label="Combined markup (%)"
        placeholder="3.25"
        inputMode="decimal"
        value={fee}
        onChange={(e) => setFee(e.target.value)}
      />
      <Button
        type="button"
        variant="secondary"
        disabled={!effective}
        onClick={() => {
          if (effective) apply(effective);
        }}
      >
        Use adjusted rate {effective}
      </Button>
      <p className="text-sm">Applies once to the suggested rate. Record flat fees as a separate expense.</p>
    </details>
  );
}
type Cash = { date: string; currency: string; amount: string };
type PrivateLog = { limit?: string; cash: Cash[] };
function myShare(list: Expense[], uid: string) {
  return list.reduce((s, e) => s + BigInt(e.splits.find((p) => p.userId === uid)?.baseAmount ?? 0), 0n);
}
export function TravelTools({ trip, list }: { trip: TripDetail; list: Expense[] }) {
  const me = useMe(),
    key = 'chickaa.user.travel.' + me.id + '.' + trip.id,
    cur = trip.baseCurrency;
  const [log, setLog] = useState<PrivateLog>(() => {
    try {
      return JSON.parse(localStorage.getItem(key) ?? 'null') ?? { cash: [] };
    } catch {
      return { cash: [] };
    }
  });
  const [budget, setBudget] = useState(log.limit ?? ''),
    [currency, setCurrency] = useState(cur),
    [amount, setAmount] = useState(''),
    [msg, setMsg] = useState('');
  const update = (next: PrivateLog) => {
    try {
      localStorage.setItem(key, JSON.stringify(next));
      setLog(next);
      setMsg('Saved on this device.');
    } catch {
      setMsg('Device storage unavailable.');
    }
  };
  if (!isCurrencyCode(cur) || !isCurrencyCode(currency)) return null;
  const share = myShare(list, me.id),
    personal = tryParseAmount(log.limit ?? '', cur),
    total = list.reduce((s, e) => s + BigInt(e.baseAmount), 0n);
  const group = outlook(total, trip.budget ? BigInt(trip.budget) : undefined, trip.startDate, trip.endDate, todayLocal());
  const runOut = exhaustion(total, BigInt(trip.budget ?? 0), trip.startDate, trip.endDate, todayLocal());
  const personalEnd = exhaustion(share, personal ?? 0n, trip.startDate, trip.endDate, todayLocal());
  const mine = outlook(share, personal ?? undefined, trip.startDate, trip.endDate, todayLocal());
  const balance = log.cash.filter((c) => c.currency === currency).reduce((s, c) => s + BigInt(c.amount), 0n);
  const n = tryParseAmount(amount, currency);
  return (
    <Card>
      <details className="space-y-3 text-sm">
        <summary className="cursor-pointer text-base font-bold">{tr('Daily targets & personal cash')}</summary>
        {group ? (
          <>
            {trip.budget && (
              <p>
                Remaining group allowance per day · {money(group.target, cur)} ({String(group.left)} days including today if
                active)
              </p>
            )}
            {group.forecast !== null && (
              <p>Estimated trip total · {money(group.forecast, cur)} based on average spending per calendar day so far</p>
            )}
          </>
        ) : (
          <p>Add trip dates to calculate daily targets.</p>
        )}
        <p>
          Your share · {money(share, cur)} {personal ? ' · ' + money(personal - share, cur) + ' left' : ''}
        </p>
        {runOut && <p>At this pace the group budget runs out by {runOut}.</p>}
        {personalEnd && <p>Your budget runs out by {personalEnd} at this pace.</p>}
        {personal && mine && <p>Your daily allowance · {money(mine.target, cur)}</p>}
        <p className="text-ink-500">Your budget and cash are private to this device and cleared on logout.</p>
        <TextField
          label={'Personal budget · ' + cur}
          inputMode="decimal"
          value={budget}
          onChange={(e) => setBudget(e.target.value)}
        />
        <Button
          variant="secondary"
          disabled={!!budget && !tryParseAmount(budget, cur)}
          onClick={() => update({ ...log, limit: budget })}
        >
          {tr('Save my budget')}
        </Button>
        {
          <>
            <SelectField label={tr('Cash currency')} value={currency} onChange={(e) => setCurrency(e.target.value)}>
              {CURRENCY_CODES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </SelectField>
            <p>Cash on hand · {money(balance, currency)}. This log does not affect shared expenses.</p>
            <TextField label={tr('Cash amount')} inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
            {[false, true].map((spent) => (
              <Button
                key={String(spent)}
                variant={spent ? 'secondary' : 'primary'}
                disabled={!n || (spent && n > balance)}
                onClick={() => {
                  if (n)
                    update({ ...log, cash: [...log.cash, { currency, date: todayLocal(), amount: String(spent ? -n : n) }] });
                  setAmount('');
                }}
              >
                {spent ? tr('Spent cash') : tr('Withdrew cash')}
              </Button>
            ))}
            {log.cash
              .slice()
              .reverse()
              .map((c, i) => (
                <p key={i}>
                  {c.date} · {c.currency} {money(c.amount, c.currency, { signed: true })}
                </p>
              ))}
          </>
        }
        <p role="status">{msg}</p>
      </details>
    </Card>
  );
}
export function Annual({ trips }: { trips: TripSummary[] }) {
  const me = useMe(),
    [year, setYear] = useState(todayLocal().slice(0, 4)),
    [report, show] = useState<string[]>([]),
    [result, setResult] = useState(''),
    [busy, setBusy] = useState(false);
  if (!trips.length) return null;
  return (
    <Card>
      <details>
        <summary className="cursor-pointer font-bold">{tr('Annual spending')}</summary>
        <TextField
          label={tr('Calendar year')}
          value={year}
          onChange={(e) => {
            setYear(e.target.value);
            setResult('');
            show([]);
          }}
          disabled={busy}
        />
        <Button
          loading={busy}
          needsNetwork
          disabled={!/^\d{4}$/.test(year)}
          onClick={async () => {
            setBusy(true);
            setResult('');
            show([]);
            try {
              const sum = new Map<string, bigint>(),
                countries = new Map<string, bigint>(),
                categories = new Map<string, bigint>(),
                comparison: string[] = [];
              let count = 0;
              const dates = new Set<string>();
              for (const t of trips) {
                const { expenses } = await api<ExpenseListResponse>('/trips/' + t.id + '/expenses');
                const part = myShare(
                  expenses.filter((e) => e.expenseDate.startsWith(year + '-')),
                  me.id,
                );
                if (!part) continue;
                const cur = t.baseCurrency;
                comparison.push(t.name + ' · ' + cur + ' ' + money(part, cur));
                sum.set(cur, (sum.get(cur) ?? 0n) + part);
                const board = await api<TripBoard>('/trips/' + t.id + '/board');
                const fallback = loadPlan(planKey(me.id, t.id)).country.trim();
                for (const e of expenses.filter((e) => e.expenseDate.startsWith(year + '-'))) {
                  const value = myShare([e], me.id);
                  if (!value) continue;
                  count++;
                  dates.add(e.expenseDate);
                  const country =
                    (board.itinerary?.find((i) => i.expense === e.id)?.country || fallback || 'Unassigned').toUpperCase() +
                    ' · ' +
                    cur;
                  countries.set(country, (countries.get(country) ?? 0n) + value);
                  const cat = CATEGORY[e.category].label + ' · ' + cur;
                  categories.set(cat, (categories.get(cat) ?? 0n) + value);
                }
              }
              const breakdown = (rows: Map<string, bigint>) =>
                [...rows]
                  .sort((a, b) => a[0].slice(-3).localeCompare(b[0].slice(-3)) || Number(b[1] - a[1]))
                  .map(([label, value]) => label + ' ' + money(value, label.slice(-3)));
              if (count)
                show([
                  comparison.length + ' trips · ' + count + ' expenses · ' + dates.size + ' spending days',
                  'Compare trips',
                  ...comparison,
                  'Countries',
                  ...breakdown(countries),
                  'Categories',
                  ...breakdown(categories),
                ]);
              setResult(
                'Your share in ' +
                  year +
                  ' · ' +
                  ([...sum].map(([cur, n]) => cur + ' ' + money(n, cur)).join(' · ') || 'No spending'),
              );
            } catch (e) {
              setResult(errorMessage(e));
            } finally {
              setBusy(false);
            }
          }}
        >
          Calculate by base currency
        </Button>
        <p role="status">{result}</p>
        {!!report.length && (
          <div className="mt-3 space-y-2 rounded-xl bg-cream p-3 text-sm">
            <h3 className="text-xl font-bold">ChickAA Wrapped · {year}</h3>
            {report.map((line, i) => (
              <p key={i} className={['Countries', 'Compare trips', 'Categories'].includes(line) ? 'pt-2 font-bold' : ''}>
                {line}
              </p>
            ))}
            <p>Set a default country in My trip planner or link an expense to a country in the shared itinerary.</p>
            <Button
              variant="secondary"
              onClick={async () => {
                try {
                  const { downloadReport } = await import('../lib/reportPdf.ts');
                  await downloadReport('ChickAA-Wrapped-' + year, 'ChickAA Wrapped ' + year, [{ title: result, rows: report }]);
                } catch (e) {
                  setResult(errorMessage(e));
                }
              }}
            >
              Save Wrapped PDF
            </Button>
          </div>
        )}
      </details>
    </Card>
  );
}
