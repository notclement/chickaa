import { tr } from '../lib/language.ts';
import type { TripBoard, TripDetail } from '@chickaa/contracts';
import { useEffect, useState } from 'react';
import { api, errorMessage, post } from '../api/client.ts';
import { useApi } from '../api/useApi.ts';
import { useMe } from '../auth/AuthContext.tsx';
import { Button, Card, FormError } from '../ui/index.tsx';
import { splitItems } from '../lib/items.ts';
import { formatAmount, isCurrencyCode, seedFrom } from '@chickaa/core';
import { money } from '../lib/money.ts';
import { useOnline } from '../offline/useOnline.ts';

export function BillClaims({
  trip,
  apply,
}: {
  trip: TripDetail;
  apply?: (
    fields: { description: string; amount: string; currency: string; exact: Record<string, string> },
    revision: string,
  ) => void;
}) {
  const me = useMe(),
    online = useOnline();
  const path = '/trips/' + trip.id + '/board';
  const { data, reload, setData } = useApi(() => (online ? api<TripBoard>(path) : Promise.resolve(undefined)), [path, online]);
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false);
  const bill = data?.bill;
  useEffect(() => {
    if (!online || busy) return;
    const timer = setInterval(
      () => {
        if (!document.hidden) void reload();
      },
      bill ? 5000 : 30000,
    );
    return () => clearInterval(timer);
  }, [online, busy, bill?.id, reload]);
  if (!bill || !online || !isCurrencyCode(bill.currency)) return null;
  const ids = trip.members.map((m) => m.userId),
    currency = bill.currency;
  const result = splitItems(bill.rows, ids, bill.fees, currency, seedFrom(bill.id));
  const change = async (op: string, index?: number, on?: boolean) => {
    setBusy(true);
    setError('');
    try {
      setData(await post<TripBoard>(path, { id: bill.id, op, index, on }));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
      void reload();
    }
  };
  return (
    <Card className="mb-3 space-y-2">
      <h2 className="font-bold">Choose your items · {bill.title}</h2>
      <p className="text-sm text-ink-700">Select everything you shared. The creator reviews the final split before saving.</p>
      {bill.rows.map((r, i) => (
        <div key={i}>
          <Button
            type="button"
            block
            disabled={busy}
            aria-pressed={r.people.includes(me.id)}
            variant={r.people.includes(me.id) ? 'primary' : 'secondary'}
            onClick={() => change('claim', i, !r.people.includes(me.id))}
          >
            {r.name} × {r.quantity} · {r.discount ? '−' : ''}
            {currency} {r.amount}
          </Button>
          <p className="text-sm">
            {trip.members
              .filter((m) => r.people.includes(m.userId))
              .map((m) => m.displayName)
              .join(', ') || 'Unclaimed'}
          </p>
        </div>
      ))}
      <p className="text-sm">
        {['Tax', 'Service', 'Tip', 'Voucher']
          .map((n, i) => (bill.fees[i] ? n + ' ' + bill.fees[i] : ''))
          .filter(Boolean)
          .join(' · ')}
      </p>
      {result && (
        <p>
          Total {money(result.total, currency)} · Your share {money(result.parts[ids.indexOf(me.id)] ?? 0n, currency)}
        </p>
      )}
      {bill.creator === me.id &&
        (apply ? (
          <Button
            type="button"
            disabled={!result || busy}
            onClick={() => {
              if (result)
                apply(
                  {
                    description: bill.title,
                    currency,
                    amount: formatAmount(result.total, currency).replaceAll(',', ''),
                    exact: Object.fromEntries(
                      ids.map((id, i) => [
                        id,
                        result.parts[i] ? formatAmount(result.parts[i]!, currency).replaceAll(',', '') : '',
                      ]),
                    ),
                  },
                  bill.revision,
                );
            }}
          >
            {tr('Use these shares')}
          </Button>
        ) : (
          <p className="text-sm">Open Add expense to apply these shares once everyone has selected.</p>
        ))}
      {(bill.creator === me.id || trip.myRole === 'owner') && (
        <Button
          type="button"
          variant="ghost"
          disabled={busy}
          onClick={() => {
            if (confirm('Close receipt and clear selections?')) void change('close');
          }}
        >
          {tr('Close receipt')}
        </Button>
      )}
      <FormError message={error} />
    </Card>
  );
}
