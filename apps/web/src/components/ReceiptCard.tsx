import { tr } from '../lib/language.ts';
import type { Expense } from '@chickaa/contracts';
import { useRef, useState } from 'react';
import { api, errorMessage } from '../api/client.ts';
import { useMe } from '../auth/AuthContext.tsx';
import { compressReceipt } from '../lib/compressImage.ts';
import { isSupporter } from '../lib/supporter.ts';
import { Button, Card, FormError } from '../ui/index.tsx';

/**
 * Receipt photo on an expense. Everyone in the trip can see it; whoever can
 * edit the expense can add, replace or remove it. Photos are shrunk on
 * the phone (~200 KB) before upload.
 */
export function ReceiptCard({ e, canChange, sponsored, onChange }: { sponsored?: boolean; e: Expense; canChange: boolean; onChange: (e: Expense) => void }) {
  const me = useMe();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string>();
  const src = e.receiptVersion ? `/api/v1/expenses/${e.id}/receipt?v=${e.receiptVersion}` : null;
  const supporter = sponsored || isSupporter(me);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setError(undefined);
    try {
      const small = await compressReceipt(file);
      onChange(
        await api<Expense>(`/expenses/${e.id}/receipt`, {
          method: 'PUT',
          body: small,
          headers: { 'Content-Type': small.type },
        }),
      );
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };
  const remove = async () => {
    if (!window.confirm('Remove the receipt photo?')) return;
    setBusy(true);
    setError(undefined);
    try {
      onChange(await api<Expense>(`/expenses/${e.id}/receipt`, { method: 'DELETE' }));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div data-testid="receipt-card">
      <Card>
        <h2 className="font-bold">🧾 Receipt</h2>
        {src && (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="mt-3 block w-full overflow-hidden rounded-2xl ring-1 ring-ink-900/10"
          >
            <img
              src={src}
              alt={`Receipt for ${e.description}`}
              className="max-h-72 w-full object-cover"
              loading="lazy"
              data-testid="receipt-thumb"
            />
          </button>
        )}
        {canChange && (
          <div className={`grid gap-2 ${src ? 'mt-3 grid-cols-2' : 'mt-2'}`}>
            <Button variant="secondary" loading={busy} needsNetwork onClick={() => input.current?.click()}>
              {src ? 'Replace photo' : '📷 Add receipt photo'}
            </Button>
            {src && (
              <Button variant="ghost" disabled={busy} needsNetwork onClick={() => void remove()}>
                {tr('Remove')}
              </Button>
            )}
            <input
              ref={input}
              type="file"
              accept="image/*"
              className="sr-only"
              aria-label="Choose a receipt photo"
              onChange={(ev) => void pick(ev.target.files?.[0])}
            />
          </div>
        )}
        <ExtraPhotos primary={!!src} id={e.id} editable={canChange} supporter={supporter} />
        <FormError message={error} />
        {open && src && (
          <div
            role="dialog"
            aria-label="Receipt photo"
            className="fixed inset-0 z-50 flex items-center justify-center bg-ink-900/90 p-3"
            onClick={() => setOpen(false)}
          >
            <img src={src} alt={`Receipt for ${e.description}`} className="max-h-full max-w-full rounded-xl" />
            <button
              type="button"
              className="absolute right-3 rounded-full bg-surface/90 px-4 py-2 font-bold"
              style={{ top: 'max(env(safe-area-inset-top), 1rem)' }}
              onClick={() => setOpen(false)}
            >
              Close
            </button>
          </div>
        )}
      </Card>
    </div>
  );
}

import { useApi } from '../api/useApi.ts';
function ExtraPhotos({
  id,
  editable,
  supporter,
  primary,
}: {
  id: string;
  editable: boolean;
  supporter: boolean;
  primary: boolean;
}) {
  const path = '/expenses/' + id;
  const { data, reload, error } = useApi(() => api<number[]>(path + '/pages'), [path]);
  const [busy, setBusy] = useState(false),
    [msg, setMsg] = useState('');
  const next = [2, 3, 4, 5].find((n) => !data?.includes(n));
  async function change(n: number, file?: File) {
    setBusy(true);
    setMsg('');
    try {
      await api(path + '/receipt/' + n, file ? { method: 'PUT', body: await compressReceipt(file) } : { method: 'DELETE' });
      await reload();
    } catch (e) {
      setMsg(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-2 text-sm">
      {data?.map((n) => (
        <div key={n}>
          <img loading="lazy" className="w-full rounded-xl" src={'/api/v1' + path + '/receipt/' + n} alt={'Receipt page ' + n} />
          {editable && (
            <Button needsNetwork disabled={busy} variant="ghost" onClick={() => confirm('Remove this page?') && void change(n)}>
              Remove page {n}
            </Button>
          )}
        </div>
      ))}
      {editable &&
        primary &&
        data &&
        next &&
        (supporter ? (
          <label className="block py-3">
            Add another receipt photo · {data.length + 1}/5
            <input
              type="file"
              accept="image/*"
              disabled={busy}
              className="block w-full"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void change(next, f);
                e.target.value = '';
              }}
            />
          </label>
        ) : (
          <a className="block py-2 underline" href="/supporter">
            One photo included · Supporters can store up to five
          </a>
        ))}
      <FormError message={msg || (error ? errorMessage(error) : undefined)} />
    </div>
  );
}
