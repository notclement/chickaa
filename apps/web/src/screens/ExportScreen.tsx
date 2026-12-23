import { tr } from '../lib/language.ts';
import { useFreshMe } from '../auth/useFreshMe.ts';
import type { BalancesResponse, Expense, ExpenseListResponse, SettlementResponse } from '@chickaa/contracts';
import { useMe } from '../auth/AuthContext.tsx';
import { useMemo, useState } from 'react';
import { useParams } from 'react-router';
import { api, errorMessage } from '../api/client.ts';
import { useApi } from '../api/useApi.ts';
import { prettyDate } from '../components/ExpenseRow.tsx';
import { CATEGORY } from '../lib/categories.ts';
import { money } from '../lib/money.ts';
import { balanceRows, plainAmount, toCsv, tripStats } from '../lib/tripStats.ts';
import { useTrip } from '../lib/useTrip.ts';
import { Button, Card, ErrorState, Loading, ScreenTitle } from '../ui/index.tsx';

const STATUS_WORD = {
  pending: 'to pay',
  sent: 'sent',
  confirmed: 'paid ✓',
  disputed: 'not received',
  cancelled: 'cancelled',
} as const;

/** Saves a file: the share sheet where the phone has one (iPhone/Android), otherwise a download. */
async function saveFile(name: string, text: string | Blob, type: string): Promise<void> {
  const file = new File([text], name, { type });
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: name });
      return;
    } catch (err) {
      if ((err as Error).name === 'AbortError') return; // closed the share sheet
    }
  }
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

/** Export a trip: spreadsheets (CSV) and a printable summary you can save as PDF. */
export function ExportScreen() {
  const { id } = useParams();

  useFreshMe();
  const { trip, nameOf, error: tripError, reload } = useTrip(id);
  const list = useApi(() => api<ExpenseListResponse>(`/trips/${id}/expenses`), [id]);
  const balances = useApi(() => api<BalancesResponse>(`/trips/${id}/balances`), [id]);
  const settle = useApi(() => api<SettlementResponse>(`/trips/${id}/settlement`), [id]);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string>();
  const expenses = useMemo(
    () =>
      [...(list.data?.expenses ?? [])].sort((a, b) =>
        a.expenseDate < b.expenseDate ? -1 : a.expenseDate > b.expenseDate ? 1 : 0,
      ),
    [list.data],
  );
  const stats = useMemo(
    () =>
      trip
        ? tripStats(
            expenses,
            trip.members.map((m) => m.userId),
          )
        : null,
    [trip, expenses],
  );

  const me = useMe();
  const [claim, setClaim] = useState<string[]>([]);
  const failed = tripError ?? list.error ?? balances.error ?? settle.error;
  if (failed)
    return (
      <ErrorState
        message={errorMessage(failed)}
        onRetry={() => {
          void reload();
          void list.reload();
          void balances.reload();
          void settle.reload();
        }}
      />
    );
  if (!trip || !list.data || !balances.data || !settle.data || !stats) return <Loading />;
  const cur = trip.baseCurrency;
  const back = `/trips/${trip.id}`;

  const slug =
    trip.name
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 40) || 'trip';
  const people = (rows: { userId: string; amount: string }[], currency: string) =>
    rows.map((r) => `${nameOf(r.userId)} ${plainAmount(r.amount, currency)}`).join('; ');
  const expensesCsv = () =>
    toCsv([
      [
        'Date',
        'Description',
        'Category',
        'Amount',
        'Currency',
        'Rate',
        `Amount (${cur})`,
        'Paid by',
        'Split',
        'Notes',
        'Added by',
        'Receipt photo',
      ],
      ...expenses.map((e: Expense) => [
        e.expenseDate,
        e.description,
        CATEGORY[e.category].label,
        plainAmount(e.amount, e.currency),
        e.currency,
        e.currency === cur ? '1' : e.rate,
        plainAmount(e.baseAmount, cur),
        people(e.payers, e.currency),
        people(e.splits, e.currency),
        e.notes ?? '',
        nameOf(e.createdBy),
        e.receiptVersion != null ? 'yes' : '',
      ]),
    ]);
  const plan = settle.data;
  const ledger = balances.data.balances;
  const reportGroups = () => [
    {
      title: 'Overview',
      rows: [stats!.count + ' expenses · ' + money(stats!.total, cur) + ' · ' + trip!.members.length + ' people'],
    },
    {
      title: 'Balances · ' + cur,
      rows: ledger.map(
        (b) =>
          nameOf(b.userId) +
          ' · paid ' +
          money(b.paid, cur) +
          ' · share ' +
          money(b.share, cur) +
          ' · net ' +
          money(b.net, cur, { signed: true }),
      ),
    },
    {
      title: plan.state === 'plan' ? 'Settlement' : 'Suggested transfers',
      rows: plan.transfers.map(
        (t) =>
          nameOf(t.fromUserId) +
          ' → ' +
          nameOf(t.toUserId) +
          ' · ' +
          money(t.amount, cur) +
          (plan.state === 'plan'
            ? ' · ' + (t.settledOutside && t.status === 'confirmed' ? 'settled another way' : STATUS_WORD[t.status])
            : ''),
      ),
    },
    { title: 'Categories', rows: stats!.byCategory.map((r) => CATEGORY[r.category].label + ' · ' + money(r.total, cur)) },
    { title: 'Daily spending', rows: stats!.byDay.map((r) => r.date + ' · ' + money(r.total, cur)) },
    {
      title: tr('Expenses'),
      rows: expenses.map((e) =>
        [
          e.expenseDate,
          e.description,
          CATEGORY[e.category].label,
          money(e.amount, e.currency) + ' ' + e.currency,
          e.currency === cur ? '' : money(e.baseAmount, cur),
          'Paid by ' + people(e.payers, e.currency),
          'Split ' + people(e.splits, e.currency),
        ]
          .filter(Boolean)
          .join(' · '),
      ),
    },
  ];
  const archive = async () => {
    setCreating(true);
    try {
      const { tripArchive } = await import('../lib/archive.ts');
      const blob = await tripArchive(
        trip!.id,
        trip!.name,
        stats!,
        cur,
        expenses,
        reportGroups(),
        expensesCsv(),
        toCsv(balanceRows(ledger, nameOf, cur)),
        plan,
      );
      await saveFile(slug + '.zip', blob, 'application/zip');
    } finally {
      setCreating(false);
    }
  };
  async function download() {
    setCreating(true);
    try {
      const { downloadReport } = await import('../lib/reportPdf.ts');
      await downloadReport(slug, trip!.name, reportGroups());
    } finally {
      setCreating(false);
    }
  }
  const save = async (fn: () => Promise<void>) => {
    setError(undefined);
    try {
      await fn();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <div className="space-y-4">
      <div className="print:hidden">
        <ScreenTitle title="Export" subtitle={trip.name} back={back} />
      </div>

      <Card className="print:hidden">
        <h2 className="font-bold">Trip archive</h2>
        <p className="my-3 text-sm">
          Build a private ZIP on this device with CSVs, exchange rates, settlement history, PDF, recap, receipts and payment
          photos you’re allowed to see. Stay online and keep the file private.
        </p>
        <Button block loading={creating} onClick={() => void save(archive)}>
          Download trip ZIP
        </Button>
      </Card>
      <Card className="print:hidden">
        <h2 className="font-bold">Spreadsheets (CSV)</h2>
        <p className="mt-1 text-sm text-ink-700">Open in Excel, Numbers or Google Sheets.</p>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Button
            variant="secondary"
            onClick={() => void save(() => saveFile(`${slug}-expenses.csv`, expensesCsv(), 'text/csv'))}
          >
            📄 Expenses
          </Button>
          <Button
            variant="secondary"
            onClick={() =>
              void save(() =>
                saveFile(`${slug}-balances.csv`, toCsv(balanceRows(balances.data!.balances, nameOf, cur)), 'text/csv'),
              )
            }
          >
            📄 Balances
          </Button>
        </div>
        <details className="mt-4 space-y-2 text-sm">
          <summary className="cursor-pointer py-2 font-bold">Reimbursement report</summary>
          <p>Choose eligible payments you made. The report totals the amounts you paid before any reimbursements.</p>
          {expenses
            .filter((e) => e.payers.some((p) => p.userId === me.id))
            .map((e) => (
              <label key={e.id} className="block py-2">
                <input
                  type="checkbox"
                  checked={claim.includes(e.id)}
                  onChange={(ev) => setClaim(ev.target.checked ? [...claim, e.id] : claim.filter((id) => id !== e.id))}
                />{' '}
                {e.expenseDate} · {e.description} · {money(e.payers.find((p) => p.userId === me.id)!.baseAmount, cur)}
              </label>
            ))}
          <Button
            variant="secondary"
            disabled={!claim.length}
            onClick={() =>
              save(async () => {
                const { downloadReport } = await import('../lib/reportPdf.ts');
                let total = 0n;
                const rows = expenses
                  .filter((e) => claim.includes(e.id))
                  .flatMap((e) => {
                    const paid = e.payers.find((p) => p.userId === me.id);
                    if (!paid) return [];
                    total += BigInt(paid.baseAmount);
                    return [
                      e.expenseDate +
                        ' · ' +
                        e.description +
                        ' · ' +
                        CATEGORY[e.category].label +
                        ' · ' +
                        e.currency +
                        ' ' +
                        money(paid.amount, e.currency) +
                        ' · ' +
                        cur +
                        ' ' +
                        money(paid.baseAmount, cur) +
                        ' · ' +
                        (e.receiptVersion ? 'Receipt on file' : 'No receipt'),
                    ];
                  });
                if (!rows.length) throw Error('Select an eligible payment.');
                await downloadReport(slug + '-claim', 'Reimbursement · ' + trip.name, [
                  { title: me.displayName + ' · ' + cur + ' ' + money(total, cur), rows },
                  {
                    title: 'Review',
                    rows: ['Amounts paid before reimbursements. Verify eligibility and attach receipts separately.'],
                  },
                ]);
              })
            }
          >
            Download reimbursement PDF
          </Button>
        </details>
        <h2 className="mt-5 font-bold">PDF</h2>
        <p className="mt-1 text-sm text-ink-700">
          The summary below, ready to print. Choose <b>Save as PDF</b> (on iPhone: Share → Print, then share the preview).
        </p>
        <Button block className="mt-3" loading={creating} onClick={() => void save(download)}>
          Download PDF
        </Button>
        <Button variant="secondary" block className="mt-3" onClick={() => window.print()}>
          🖨️ Print / Save as PDF
        </Button>
        {error && <p className="mt-2 text-sm text-owes">{error}</p>}
      </Card>

      {/* The printable summary. */}
      <article
        className="space-y-4 rounded-3xl bg-white p-5 text-sm shadow-sm ring-1 ring-ink-900/5 print:p-0 print:shadow-none print:ring-0"
        data-testid="report"
      >
        <header>
          <h1 className="text-xl font-extrabold">{trip.name}</h1>
          <p className="text-ink-700">
            {trip.startDate ? `${prettyDate(trip.startDate)}${trip.endDate ? ` – ${prettyDate(trip.endDate)}` : ''} · ` : ''}
            {trip.members.length} {trip.members.length === 1 ? 'person' : 'people'} · {stats.count} expense
            {stats.count === 1 ? '' : 's'} · total <b>{money(stats.total, cur)}</b>
          </p>
        </header>

        <section>
          <h2 className="font-bold">{tr('Balances')}</h2>
          <table className="mt-1 w-full tabular-nums">
            <thead className="text-left text-xs text-ink-500">
              <tr>
                <th className="py-1 font-semibold">Person</th>
                <th className="py-1 text-right font-semibold">Paid</th>
                <th className="py-1 text-right font-semibold">Share</th>
                <th className="py-1 text-right font-semibold">Net</th>
              </tr>
            </thead>
            <tbody>
              {balances.data.balances.map((b) => (
                <tr key={b.userId} className="border-t border-ink-900/5">
                  <td className="py-1">{nameOf(b.userId)}</td>
                  <td className="py-1 text-right">{money(b.paid, cur)}</td>
                  <td className="py-1 text-right">{money(b.share, cur)}</td>
                  <td
                    className={`py-1 text-right font-semibold ${BigInt(b.net) > 0n ? 'text-owed' : BigInt(b.net) < 0n ? 'text-owes' : ''}`}
                  >
                    {money(b.net, cur, { signed: true })}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        {settle.data && settle.data.transfers.length > 0 && (
          <section>
            <h2 className="font-bold">{settle.data.state === 'plan' ? 'Settle up' : 'To settle up'}</h2>
            <ul className="mt-1 space-y-0.5">
              {settle.data.transfers.map((t) => (
                <li key={t.id}>
                  {nameOf(t.fromUserId)} → {nameOf(t.toUserId)}: <b>{money(t.amount, cur)}</b>
                  {settle.data!.state === 'plan' && (
                    <span className="text-ink-500">
                      {' '}
                      · {t.settledOutside && t.status === 'confirmed' ? 'settled another way' : STATUS_WORD[t.status]}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        <section>
          <h2 className="font-bold">By category</h2>
          <ul className="mt-1 space-y-0.5">
            {stats.byCategory.map((c) => (
              <li key={c.category}>
                {CATEGORY[c.category].emoji} {CATEGORY[c.category].label}: {money(c.total, cur)}
              </li>
            ))}
          </ul>
        </section>

        <section>
          <h2 className="font-bold">{tr('Expenses')}</h2>
          <table className="mt-1 w-full">
            <thead className="text-left text-xs text-ink-500">
              <tr>
                <th className="py-1 font-semibold">{tr('Date')}</th>
                <th className="py-1 font-semibold">What</th>
                <th className="py-1 font-semibold">{tr('Paid by')}</th>
                <th className="py-1 text-right font-semibold">{tr('Amount')}</th>
              </tr>
            </thead>
            <tbody>
              {expenses.map((e) => (
                <tr key={e.id} className="border-t border-ink-900/5 align-top">
                  <td className="whitespace-nowrap py-1 pr-2">{e.expenseDate.slice(5)}</td>
                  <td className="py-1 pr-2">
                    {e.description}
                    <span className="block text-xs text-ink-500">
                      {CATEGORY[e.category].label} · split {e.splits.length} way
                      {e.splits.length === 1 ? '' : 's'}
                    </span>
                  </td>
                  <td className="py-1 pr-2">{e.payers.map((p) => nameOf(p.userId)).join(', ')}</td>
                  <td className="whitespace-nowrap py-1 text-right tabular-nums">
                    {money(e.amount, e.currency)}
                    {e.currency !== cur && <span className="block text-xs text-ink-500">{money(e.baseAmount, cur)}</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <footer className="text-xs text-ink-500">Made with ChickAA · 别鸡较 · {new Date().toLocaleDateString()}</footer>
      </article>
    </div>
  );
}
