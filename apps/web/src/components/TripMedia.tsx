import { Batch } from './Batch.tsx';
import { tr } from '../lib/language.ts';
import { useState } from 'react';
import { api, errorMessage, del } from '../api/client.ts';
import { compressReceipt } from '../lib/compressImage.ts';
import { readSplitwise } from '../lib/splitwise.ts';
import type { TripDetail, Expense } from '@chickaa/contracts';
import { Button, FormError } from '../ui/index.tsx';

export function TripMedia({ trip, list, refresh }: { trip: TripDetail; list: Expense[]; refresh: () => void }) {
  const path = '/trips/' + trip.id + '/cover';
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
  async function preset(name: string) {
    if (version && !confirm('Replace the shared trip cover?')) return;
    setBusy(true);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 1200;
      canvas.height = 480;
      const ctx = canvas.getContext('2d')!;
      const pic = new Image();
      pic.src = '/icons/' + name + '-512.png';
      await pic.decode();
      const grad = ctx.createLinearGradient(0, 0, 1200, 440);
      grad.addColorStop(0, name === 'lagoon' ? '#082b42' : name === 'berry' ? '#4b1940' : '#702349');
      grad.addColorStop(1, name === 'lagoon' ? '#36b7bb' : name === 'berry' ? '#ce719b' : '#ff944d');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 1200, 480);
      ctx.fillStyle = '#fff2';
      for (let i = 0; i < 6; i++) {
        ctx.beginPath();
        ctx.arc(i * 260, 470, 110 + i * 22, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 32px system-ui';
      ctx.fillText('ChickAA   /   TRAVEL', 150, 195);
      ctx.font = 'bold 70px system-ui';
      ctx.fillText(trip.name, 150, 292, 520);
      ctx.translate(885, 240);
      ctx.rotate(0.12);
      ctx.drawImage(pic, -135, -135, 270, 270);
      const file = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.88));
      if (!file) throw Error('Canvas unavailable');
      const res = await api<{ version: string }>(path, { method: 'PUT', body: file });
      setVersion(res.version);
      setError('');
      refresh();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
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
      {trip.status === 'active' && <Batch trip={trip} list={list} refresh={refresh} />}
      {owner && (
        <details className="text-sm">
          <summary className="cursor-pointer py-2 font-semibold text-tangerine-600">
            {tr('Cover photo & Splitwise import')}
          </summary>
          {
            <fieldset className="space-y-3 rounded-2xl bg-white p-4" disabled={busy}>
              <p>Choose a cover or upload your own</p>
              <div className="flex gap-2">
                {['lagoon', 'berry', 'sunset'].map((n) => (
                  <button key={n} className="rounded-xl bg-cream p-2 capitalize" onClick={() => void preset(n)}>
                    <img className="mx-auto size-12" src={'/icons/' + n + '-192.png'} alt="" />
                    {n} cover
                  </button>
                ))}
              </div>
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
          }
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
