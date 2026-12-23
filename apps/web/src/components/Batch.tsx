import { useEffect, useRef, useState } from 'react';
import type { TripDetail, Expense } from '@chickaa/contracts';
import { CURRENCY_CODES, suggestCategory, isCurrencyCode, formatAmount } from '@chickaa/core';
import { bankRows, fingerprint, type Draft } from '../lib/batch.ts';
import { parseReceipt, recognize } from '../lib/receipt.ts';
import { api, errorMessage } from '../api/client.ts';
import { useMe } from '../auth/AuthContext.tsx';
import { Button, TextField, SelectField, FormError } from '../ui/index.tsx';
import { CATEGORY } from '../lib/categories.ts';
import { useUnsavedChanges } from '../pwa/unsavedChanges.ts';
type Row = Draft & { id: string; chosen: boolean };
export function Batch({ trip, list, refresh }: { trip: TripDetail; list: Expense[]; refresh: () => void }) {
  const me = useMe(),
    [rows, set] = useState<Row[]>([]),
    [busy, working] = useState(false),
    [msg, say] = useState(''),
    [error, fail] = useState('');
  const job = useRef<AbortController | null>(null);
  useEffect(() => () => job.current?.abort(), []);
  useUnsavedChanges(!!rows.length || busy);
  const seen = new Set(
    (rows.length ? list : []).map((e) =>
      isCurrencyCode(e.currency)
        ? fingerprint({
            description: e.description,
            date: e.expenseDate,
            currency: e.currency,
            amount: formatAmount(BigInt(e.amount), e.currency).replaceAll(',', ''),
          })
        : '',
    ),
  );
  const duplicates = rows.map((r) => {
    const k = fingerprint(r);
    const dup = k && seen.has(k);
    seen.add(k);
    return dup;
  });
  const chosen = rows.filter((r) => r.chosen);
  async function read(files: File[], csv: boolean) {
    if (!files.length || !isCurrencyCode(trip.baseCurrency)) return;
    working(true);
    fail('');
    say('');
    const ac = (job.current = new AbortController());
    try {
      if (files.length > 10 || files.some((f) => f.size > (csv ? 1 : 20) * 1024 * 1024))
        throw Error('Use up to ten images of 20 MB each or a 1 MB CSV.');
      const drafts: Draft[] = [];
      if (csv) drafts.push(...bankRows(await files[0]!.text(), trip.baseCurrency));
      else
        for (const f of files) {
          if (ac.signal.aborted) return;
          say('Scanning ' + (drafts.length + 1) + ' of ' + files.length);
          const timeout = setTimeout(() => ac.abort(), 60000);
          const text = await Promise.race([
            recognize(f, false, ac.signal),
            new Promise<never>((_, reject) =>
              ac.signal.addEventListener('abort', () => reject(Error('Scan stopped. Try a smaller image.')), { once: true }),
            ),
          ]).finally(() => clearTimeout(timeout));
          const scan = parseReceipt(text, trip.baseCurrency);
          drafts.push({
            description: scan.description ?? '',
            amount: scan.amount ?? '',
            currency: scan.currency ?? trip.baseCurrency,
            date: scan.date ?? '',
          });
        }
      set(drafts.map((d) => ({ ...d, id: crypto.randomUUID(), chosen: false })));
      say('Check each row. Only selected entries will be shared.');
    } catch (e) {
      fail(errorMessage(e));
      say('');
    } finally {
      working(false);
    }
  }
  async function save() {
    if (
      !confirm(
        'Share ' + chosen.length + ' expenses, paid by you and split equally with all ' + trip.members.length + ' members?',
      )
    )
      return;
    working(true);
    fail('');
    say('');
    try {
      for (const r of chosen) {
        await api('/trips/' + trip.id + '/expenses', {
          method: 'POST',
          json: {
            clientId: r.id,
            expenseDate: r.date,
            description: r.description.trim(),
            amount: r.amount,
            currency: r.currency,
            category: suggestCategory(r.description) ?? 'other',
            payers: [{ userId: me.id, amount: r.amount }],
            split: { type: 'equal', participants: trip.members.map((m) => m.userId) },
          },
        });
        set((old) => old.filter((x) => x.id !== r.id));
      }
      say('Selected expenses saved.');
    } catch (e) {
      fail('Stopped. Check remaining entries. ' + errorMessage(e));
    } finally {
      working(false);
      refresh();
    }
  }
  return (
    <details className="text-sm">
      <summary className="cursor-pointer py-2 font-semibold text-tangerine-600">
        Scan multiple receipts or import bank CSV
      </summary>
      <fieldset disabled={busy} className="space-y-3 rounded-2xl bg-white p-4">
        <p>
          Read locally. Only saved expenses go to your group. You pay, everyone splits equally, and the trip rate applies. Use Add
          expense for other splits.
        </p>
        {!rows.length && (
          <>
            <label className="block">
              Receipt images · up to 10
              <input
                className="block w-full"
                type="file"
                multiple
                accept="image/*"
                onChange={(e) => {
                  void read(Array.from(e.target.files ?? []), false);
                  e.target.value = '';
                }}
              />
            </label>
            <label className="block">
              Bank CSV · debit transactions only
              <input
                className="block w-full"
                type="file"
                accept=".csv"
                onChange={(e) => {
                  void read(Array.from(e.target.files ?? []), true);
                  e.target.value = '';
                }}
              />
            </label>
            <p>
              Columns: Date (YYYY-MM-DD), Description, Debit (positive) or Amount (negative). Currency defaults to{' '}
              {trip.baseCurrency}. Credits are skipped.
            </p>
          </>
        )}
        {rows.map((r, i) => {
          const patch = (part: Partial<Row>) => set((old) => old.map((x) => (x.id === r.id ? { ...x, ...part } : x)));
          return (
            <div className="space-y-2 border-t pt-3" key={r.id}>
              <TextField
                label="Merchant or description"
                value={r.description}
                maxLength={80}
                onChange={(e) => patch({ description: e.target.value })}
              />
              <TextField type="date" label="Purchase date" value={r.date} onChange={(e) => patch({ date: e.target.value })} />
              <div className="flex gap-2">
                <TextField
                  label="Purchase amount"
                  inputMode="decimal"
                  value={r.amount}
                  onChange={(e) => patch({ amount: e.target.value })}
                />
                <SelectField label="Currency" value={r.currency} onChange={(e) => patch({ currency: e.target.value })}>
                  {CURRENCY_CODES.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </SelectField>
              </div>
              <label className="block py-2">
                <input type="checkbox" checked={r.chosen} onChange={(e) => patch({ chosen: e.target.checked })} /> Include ·{' '}
                {CATEGORY[suggestCategory(r.description) ?? 'other'].label}
              </label>
              {duplicates[i] && <strong>Possible duplicate · verify before including</strong>}
            </div>
          );
        })}
        {!!rows.length && (
          <>
            <Button
              needsNetwork
              disabled={!chosen.length || chosen.some((r) => !r.date || !r.description.trim() || !fingerprint(r))}
              onClick={save}
            >
              Save {chosen.length} selected
            </Button>
            <Button
              variant="ghost"
              onClick={() => {
                set([]);
                say('');
                fail('');
              }}
            >
              Discard preview
            </Button>
          </>
        )}
        <p role="status">{msg}</p>
        <FormError message={error} />
      </fieldset>
    </details>
  );
}
