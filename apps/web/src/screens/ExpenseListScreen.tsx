import {tr} from '../lib/language.ts';
import type { ExpenseCategory, ExpenseListResponse } from '@chickaa/contracts';
import { EXPENSE_CATEGORIES } from '@chickaa/core';
import { useState } from 'react';
import { useParams, useSearchParams } from 'react-router';
import { api, errorMessage } from '../api/client.ts';
import { useApi } from '../api/useApi.ts';
import { useMe } from '../auth/AuthContext.tsx';
import { ExpenseRow, groupByDate, prettyDate } from '../components/ExpenseRow.tsx';
import { CATEGORY } from '../lib/categories.ts';
import { money } from '../lib/money.ts';
import { useTrip } from '../lib/useTrip.ts';
import { ButtonLink, Card, ErrorState, Loading, ScreenTitle, TextField, SelectField } from '../ui/index.tsx';

export function ExpenseListScreen() {
  const { id } = useParams();
  const me = useMe();
  const { trip, nameOf } = useTrip(id);
  const [q, setQ] = useState('');
  const [payer, setPayer] = useState('');
  const [date, setDate] = useState('');
  const [missing, setMissing] = useState(false);
  const [params, setParams] = useSearchParams();
  const { data, error, loading, reload } = useApi(() => api<ExpenseListResponse>(`/trips/${id}/expenses`), [id]);

  if (error) return <ErrorState message={errorMessage(error)} onRetry={reload} />;
  if (loading && !data) return <Loading />;
  const all = data?.expenses ?? [];
  const filter = EXPENSE_CATEGORIES.find((c) => c === params.get('category')) ?? null;
  const query = q.trim().toLowerCase();
  const searching = !!(query || date || payer || missing);
  const matches = all.filter(
    (e) =>
      (!missing || !e.receiptVersion) &&
      (!date || date === e.expenseDate) &&
      (!payer || e.payers.some((p) => p.userId === payer)) &&
      (!query || [e.description, e.notes, ...e.payers.map((p) => nameOf(p.userId))].some((v) => v?.toLowerCase().includes(query))),
  );
  const list = filter ? matches.filter((e) => e.category === filter) : matches;
  const used = EXPENSE_CATEGORIES.filter((c) => all.some((e) => e.category === c));
  const filteredTotal = list.reduce((sum, e) => sum + BigInt(e.baseAmount), 0n);
  const pick = (c: ExpenseCategory | null) => setParams(c ? { category: c } : {}, { replace: true });

  return (
    <div className="space-y-4">
      <ScreenTitle title={tr("Expenses")} subtitle={trip?.name} back={`/trips/${id}`} />
      {trip?.status === 'active' && trip.myRole !== 'viewer' && (
        <ButtonLink to={`/trips/${id}/expenses/new`} block needsNetwork>
          ＋ Add expense
        </ButtonLink>
      )}
      {all.length > 0 && (
        <div className="space-y-2">
          <TextField
            type="search"
            label="Search expenses"
            placeholder="Description, notes or payer"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          <details>
            <summary className="cursor-pointer py-2 text-sm font-bold">More filters{date || payer || missing ? ' · active' : ''}</summary>
            <div className="space-y-3">
              <SelectField label="Payer" value={payer} onChange={(e) => setPayer(e.target.value)}>
                <option value="">Anyone</option>
                {trip?.members.map((m) => (
                  <option key={m.userId} value={m.userId}>
                    {m.displayName}
                  </option>
                ))}
              </SelectField>
              <TextField label="Expense date" type="date" value={date} onChange={(e) => setDate(e.target.value)} />
              <label className="flex gap-2">
                <input type="checkbox" checked={missing} onChange={(e) => setMissing(e.target.checked)} />
                Missing receipt
              </label>
            </div>
          </details>
          {searching && (
            <button
              type="button"
              className="font-semibold text-tangerine-600"
              onClick={() => {
                setQ('');
                setDate('');
                setPayer('');
                setMissing(false);
                pick(null);
              }}
            >
              Clear all filters
            </button>
          )}
        </div>
      )}
      {used.length > 1 && (
        <div className="-mx-4 flex gap-1.5 overflow-x-auto px-4 pb-1" role="group" aria-label="Filter by category">
          <FilterChip active={!filter} onClick={() => pick(null)}>
            All · {matches.length}
          </FilterChip>
          {used.map((c) => (
            <FilterChip key={c} active={filter === c} onClick={() => pick(filter === c ? null : c)}>
              <span aria-hidden>{CATEGORY[c].emoji}</span> {CATEGORY[c].label} · {matches.filter((e) => e.category === c).length}
            </FilterChip>
          ))}
        </div>
      )}
      {(filter || searching) && trip && list.length > 0 && (
        <p className="text-sm text-ink-700" data-testid="category-total">
          {filter ? CATEGORY[filter].label : 'Matches'}: <b>{money(filteredTotal, trip.baseCurrency)}</b> across {list.length} expense
          {list.length === 1 ? '' : 's'}
        </p>
      )}
      {list.length === 0 ? (
        <Card className="text-center text-ink-700">
          {searching ? 'No matching expenses.' : filter ? `No ${CATEGORY[filter].label.toLowerCase()} expenses.` : 'No expenses yet.'}
        </Card>
      ) : (
        groupByDate(list).map(([date, rows]) => (
          <section key={date}>
            <h2 className="mb-1 text-sm font-bold uppercase tracking-wider text-ink-500">{prettyDate(date)}</h2>
            <Card className="!py-1">
              <ul className="divide-y divide-ink-900/5">
                {rows.map((e) => (
                  <li key={e.id}>
                    <ExpenseRow e={e} me={me.id} nameOf={nameOf} />
                  </li>
                ))}
              </ul>
            </Card>
          </section>
        ))
      )}
    </div>
  );
}

function FilterChip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`min-h-11 shrink-0 whitespace-nowrap rounded-full px-3 text-sm font-semibold ring-1 ${active ? 'bg-ink-900 text-cream ring-ink-900' : 'bg-white ring-ink-900/10'}`}
    >
      {children}
    </button>
  );
}
