import { tr } from '../lib/language.ts';
import type { TripDetail, Expense, TripSummary, ExpenseListResponse } from '@chickaa/contracts';
import { CURRENCY_CODES, isCurrencyCode } from '@chickaa/core';
import { useState } from 'react';
import { Link } from 'react-router';
import { useMe } from '../auth/AuthContext.tsx';
import { errorMessage, api } from '../api/client.ts';
import { Button, Card, SelectField, TextField } from '../ui/index.tsx';
import { money, todayLocal, tryParseAmount } from '../lib/money.ts';
import { cardRate, outlook } from '../lib/travel.ts';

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
            {me.supporter.active && group.forecast !== null && (
              <p>Estimated trip total · {money(group.forecast, cur)} based on average spending per calendar day so far</p>
            )}
          </>
        ) : (
          <p>Add trip dates to calculate daily targets.</p>
        )}
        <p>
          Your share · {money(share, cur)} {personal ? ' · ' + money(personal - share, cur) + ' left' : ''}
        </p>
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
        {me.supporter.active ? (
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
        ) : (
          <Link className="block underline" to="/supporter">
            Forecasts & foreign cash log · Supporter
          </Link>
        )}
        <p role="status">{msg}</p>
      </details>
    </Card>
  );
}
export function Annual({ trips }: { trips: TripSummary[] }) {
  const me = useMe(),
    [year, setYear] = useState(todayLocal().slice(0, 4)),
    [result, setResult] = useState(''),
    [busy, setBusy] = useState(false);
  if (!trips.length || !me.supporter.active) return null;
  return (
    <Card>
      <details>
        <summary className="cursor-pointer font-bold">{tr('Annual spending · Supporter')}</summary>
        <TextField
          label={tr('Calendar year')}
          value={year}
          onChange={(e) => {
            setYear(e.target.value);
            setResult('');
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
            try {
              const sum = new Map<string, bigint>();
              for (const t of trips) {
                const { expenses } = await api<ExpenseListResponse>('/trips/' + t.id + '/expenses');
                const part = myShare(
                  expenses.filter((e) => e.expenseDate.startsWith(year + '-')),
                  me.id,
                );
                if (part) sum.set(t.baseCurrency, (sum.get(t.baseCurrency) ?? 0n) + part);
              }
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
      </details>
    </Card>
  );
}
