import { tr } from '../lib/language.ts';
import { useState } from 'react';
import { useMe } from '../auth/AuthContext.tsx';
import { api, errorMessage, del } from '../api/client.ts';
import { compressReceipt } from '../lib/compressImage.ts';
import { readSplitwise } from '../lib/splitwise.ts';
import type { TripDetail, Expense } from '@chickaa/contracts';
import { Button, FormError } from '../ui/index.tsx';
import { Link } from 'react-router';

export function TripMedia({ trip, list, refresh }: { trip: TripDetail; list: Expense[]; refresh: () => void }) {
  const me = useMe(),
    path = '/trips/' + trip.id + '/cover';
  const [rows, setRows] = useState<(ReturnType<typeof readSplitwise>[number] & { clientId: string })[]>([]);
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const [version, setVersion] = useState(trip.coverVersion);
  const [notice, setNotice] = useState('');
  const owner = trip.myRole === 'owner' && trip.status === 'active';
  const select = async (file: File) => {
    setError('');
    setRows([]);
    setNotice('');
    try {
      if (file.size > 1024 * 1024) throw Error('Choose a CSV under 1 MB.');
      const parsed = readSplitwise(await file.text(), trip.members);
      const seen = new Set<string>();
      for (const r of parsed) {
        const k = [r.expenseDate, r.description, r.currency, r.amount].join('|');
        if (
          seen.has(k) ||
          list.some((e) => e.expenseDate === r.expenseDate && e.description === r.description && e.currency === r.currency)
        )
          throw Error('Possible duplicate on ' + r.expenseDate + ': ' + r.description + '. Review your file.');
        seen.add(k);
      }
      setRows(parsed.map((r) => ({ ...r, clientId: crypto.randomUUID() })));
    } catch (e) {
      setError(errorMessage(e));
    }
  };
  async function save() {
    setBusy(true);
    setError('');
    try {
      for (const r of rows) {
        await api('/trips/' + trip.id + '/expenses', { method: 'POST', headers: { 'X-Import': 'splitwise' }, json: r });
        setRows((prev) => prev.filter((x) => x.clientId !== r.clientId));
      }
      setNotice('Import complete.');
    } catch (e) {
      setError('Stopped. Only unsaved rows remain. ' + errorMessage(e));
    } finally {
      refresh();
      setBusy(false);
    }
  }
  return (
    <>
      {version && (
        <img className="h-40 w-full rounded-3xl object-cover" src={'/api/v1' + path + '?v=' + version} alt="Trip cover" />
      )}
      {owner && (
        <details className="text-sm">
          <summary className="cursor-pointer py-2 font-semibold text-tangerine-600">
            {tr('Cover photo & Splitwise import · Supporter')}
          </summary>
          {me.supporter.active ? (
            <fieldset className="space-y-3 rounded-2xl bg-white p-4" disabled={busy}>
              <label className="block">
                Trip cover visible to all members
                <input
                  className="block w-full"
                  type="file"
                  accept="image/*"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    try {
                      setBusy(true);
                      const res = await api<{ version: string }>(path, { method: 'PUT', body: await compressReceipt(file) });
                      setVersion(res.version);
                      setError('');
                      refresh();
                    } catch (e) {
                      setError(errorMessage(e));
                    } finally {
                      setBusy(false);
                    }
                  }}
                />
              </label>
              <label className="block">
                Splitwise CSV · up to 100 single-payer expenses
                <input
                  className="block w-full"
                  type="file"
                  accept=".csv"
                  onChange={(e) => {
                    if (e.target.files?.[0]) void select(e.target.files[0]);
                  }}
                />
              </label>
              <p>
                Member names must match. The sole creditor is treated as the payer. Check the preview. Foreign expenses use the
                daily rate.
              </p>
              {rows.map((r) => (
                <p key={r.clientId}>
                  {r.expenseDate} · {r.description} · {trip.members.find((m) => m.userId === r.payers[0]?.userId)?.displayName}{' '}
                  paid {r.currency} {r.amount}
                  {r.split.type === 'exact' &&
                    r.split.amounts.map((a) => (
                      <small className="block" key={a.userId}>
                        {trip.members.find((m) => m.userId === a.userId)?.displayName} · {a.amount}
                      </small>
                    ))}
                </p>
              ))}
              {!!rows.length && (
                <Button needsNetwork onClick={save}>
                  Import {rows.length} expenses
                </Button>
              )}
            </fieldset>
          ) : (
            <Link to="/supporter" className="underline">
              See Supporter features
            </Link>
          )}
          {version && (
            <Button
              variant="ghost"
              onClick={async () => {
                if (confirm('Remove trip cover?'))
                  try {
                    await del(path);
                    setVersion(null);
                    refresh();
                  } catch (e) {
                    setError(errorMessage(e));
                  }
              }}
            >
              Remove cover
            </Button>
          )}
          <FormError message={error} />
          <p role="status">{notice}</p>
        </details>
      )}
    </>
  );
}
