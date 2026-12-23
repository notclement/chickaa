import {tr} from '../lib/language.ts';
import { post,errorMessage } from '../api/client.ts';
import { useState } from 'react';
import type { Member } from '@chickaa/contracts';
import { formatAmount, type CurrencyCode } from '@chickaa/core';
import { splitItems, type Item } from '../lib/items.ts';
import { money } from '../lib/money.ts';
import { Button, TextField } from '../ui/index.tsx';
import { useUnsavedChanges } from '../pwa/unsavedChanges.ts';
import type { Scan } from '../lib/receipt.ts';

export function ItemSplit({
  members,
  currency,
  total,
  seed,
  scan,tripId,description,
  apply,
  cancel,
}: {
  members: Member[];
  currency: CurrencyCode;
  total: bigint | null;
  seed: number;
  scan?: Scan;tripId:string;description:string;
  apply: (exact: Record<string, string>) => void;
  cancel: () => void;
}) {
  const ids = members.map((m) => m.userId);
  const blank = { name: '', amount: '', people: ids, quantity: '1', discount: false };
  const [rows, setRows] = useState<Item[]>(() => (scan?.lines.length ? scan.lines.map((r) => ({ ...blank, ...r })) : [blank]));
  const [fees, setFees] = useState(scan?.currency===currency&&scan.fees?scan.fees:['', '', '', '']);
  const [notice,setNotice]=useState('');
  useUnsavedChanges(true);
  const result = splitItems(rows, ids, fees, currency, seed);
  function update(i: number, patch: Partial<Item>) {
    setRows(rows.map((row, j) => (i === j ? { ...row, ...patch } : row)));
  }
  return (
    <section className="my-3 space-y-3 rounded-2xl bg-cream p-3">
      <h3 className="font-bold">Split by item · {currency}</h3>
      <p className="text-sm">
        Check each unit price and choose who shared it. Applying replaces the split with exact amounts. Shared drafts are visible to trip members. Check scanned fees before applying.
      </p>
      {rows.map((row, i) => (
        <fieldset key={i} className="space-y-2 border-b border-ink-900/10 pb-3">
          <TextField label={'Item ' + (i + 1)} value={row.name} onChange={(e) => update(i, { name: e.target.value })} />
          <div className="grid grid-cols-[1fr_5rem] gap-2">
            <TextField label="Unit price" inputMode="decimal" value={row.amount} onChange={(e) => update(i, { amount: e.target.value })} />
            <TextField label="Qty" inputMode="numeric" value={row.quantity} onChange={(e) => update(i, { quantity: e.target.value })} />
          </div>
          <div className="flex flex-wrap gap-1">
            {members.map((m) => {
              const on = row.people.includes(m.userId);
              return (
                <button
                  key={m.userId}
                  type="button"
                  aria-pressed={on}
                  className={'min-h-11 rounded-full px-3 py-2 text-sm font-semibold ' + (on ? 'bg-ink-900 text-cream' : 'bg-white')}
                  onClick={() => update(i, { people: on ? row.people.filter((id) => id !== m.userId) : [...row.people, m.userId] })}
                >
                  {m.displayName}
                </button>
              );
            })}
          </div>
          <div className="flex justify-between text-sm">
            <label>
              <input type="checkbox" checked={row.discount} onChange={(e) => update(i, { discount: e.target.checked })} /> Discount
            </label>
            <button type="button" className="font-bold text-owes" onClick={() => setRows(rows.filter((_, j) => i !== j))}>
              Remove item
            </button>
          </div>
        </fieldset>
      ))}
      <Button type="button" variant="secondary" onClick={() => setRows([...rows, blank])}>
        Add item
      </Button>
      <p className="text-sm">Shared adjustments are proportional. Enter only amounts excluded from item prices.</p>
      {scan?.charges.map((r, i) => (
        <p key={i} className="text-xs">
          {r}
        </p>
      ))}
      <div className="grid grid-cols-2 gap-2">
        {['Tax', 'Service charge', 'Tip', 'Voucher'].map((name, i) => (
          <TextField
            key={name}
            label={name}
            inputMode="decimal"
            placeholder="0"
            value={fees[i]}
            onChange={(e) => setFees(fees.map((v, j) => (i === j ? e.target.value : v)))}
          />
        ))}
      </div>
      {result ? (
        <div aria-live="polite" className="text-sm">
          {members.map((m, i) => (
            <p key={m.userId} className="flex justify-between">
              {m.displayName}
              <b>{money(result.parts[i]!, currency)}</b>
            </p>
          ))}
          <p className="mt-2 font-bold">Total {money(result.total, currency)}</p>
          {total !== result.total && (
            <p className="text-owes">
              {total ? 'Difference: ' + money(total - result.total, currency, { signed: true }) : 'Enter the expense total above.'}
            </p>
          )}
        </div>
      ) : (
        <p>Check every price, quantity, assignment and discount.</p>
      )}
      <Button type="button" variant="secondary" block needsNetwork onClick={async()=>{
        try{await post('/trips/'+tripId+'/board',{op:'share',title:description||'Shared meal',currency,fees,rows});setNotice('Shared. Return to the trip to choose items with everyone.')}catch(e){setNotice(errorMessage(e))}
      }}>{tr("Let everyone choose items")}</Button>
      {notice&&<p role="status">{notice}</p>}
      <Button
        block
        type="button"
        disabled={!result || result.total !== total}
        onClick={() => {
          if (result && total === result.total)
            apply(
              Object.fromEntries(ids.map((id, i) => [id, result.parts[i] ? formatAmount(result.parts[i]!, currency).replaceAll(',', '') : ''])),
            );
        }}
      >
        {tr("Apply item split")}
      </Button>
      <Button block type="button" variant="ghost" onClick={cancel}>
        {tr("Discard item changes")}
      </Button>
    </section>
  );
}
