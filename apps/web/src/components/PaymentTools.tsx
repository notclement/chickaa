import { tr } from '../lib/language.ts';
import type { SettlementTransfer } from '@chickaa/contracts';
import { CURRENCY_CODES, crc16, formatAmount, isCurrencyCode } from '@chickaa/core';
import { useState } from 'react';
import { useParams } from 'react-router';
import { useMe } from '../auth/AuthContext.tsx';
import { api, errorMessage } from '../api/client.ts';
import { compressReceipt } from '../lib/compressImage.ts';
import { Button, SelectField, TextField } from '../ui/index.tsx';
import QRCode from 'qrcode';

export function personalQr(phone: string, amount: string) {
  const number = phone.replace(/\s/g, '').replace(/^\+65/, '');
  if (!/^[89]\d{7}$/.test(number) || !/^\d{1,10}\.\d{2}$/.test(amount) || Number(amount) <= 0)
    throw Error('Check the registered Singapore mobile number and amount.');
  const data =
    '00020101021126380009SG.PAYNOW010100211+65' +
    number +
    '0301052040000530370254' +
    String(amount.length).padStart(2, '0') +
    amount +
    '5802SG5902NA6009SINGAPORE6304';
  return data + crc16(data);
}
type Props = { t: SettlementTransfer; receive: boolean; act: (key: string, path: string, body?: unknown) => Promise<void> };
export function PaymentTools({ t, receive, act }: Props) {
  const { id } = useParams(),
    me = useMe();
  const plain = isCurrencyCode(t.currency) ? formatAmount(BigInt(t.amount), t.currency).replaceAll(',', '') : t.amount;
  const [credit, setCredit] = useState(plain),
    [currency, setCurrency] = useState(t.currency),
    [actual, setActual] = useState('');
  const [phone, setPhone] = useState(''),
    [qr, setQr] = useState(''),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false);
  const [ref] = useState(() => crypto.randomUUID());
  const proof = '/settlements/' + t.id + '/proof';
  const open = t.status !== 'confirmed' && t.status !== 'cancelled';
  const payer = t.fromUserId === me.id;
  if (!receive && !payer) return null;
  if (!open && !t.id) return null;
  return (
    <details className="mt-2 space-y-3 text-sm">
      <summary className="cursor-pointer py-2 font-semibold text-tangerine-600">{tr('Payment options')}</summary>
      {open && receive && (
        <>
          <TextField
            label={'Credit against balance · ' + t.currency}
            inputMode="decimal"
            value={credit}
            onChange={(e) => {
              setCredit(e.target.value);
              setQr('');
            }}
          />
          <SelectField
            label={tr('Currency received')}
            value={currency}
            onChange={(e) => {
              setCurrency(e.target.value);
              setQr('');
            }}
          >
            {CURRENCY_CODES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </SelectField>
          {currency !== t.currency && (
            <TextField
              label={'Actual payment · ' + currency}
              hint="Agree on the equivalent amount together before confirming."
              inputMode="decimal"
              value={actual}
              onChange={(e) => {
                setActual(e.target.value);
                setQr('');
              }}
            />
          )}
          {currency === 'SGD' && t.toUserId === me.id && (
            <>
              <TextField
                label={tr('Your PayNow mobile')}
                hint="Generated locally. Scan with a banking app and verify recipient and amount before paying."
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value);
                  setQr('');
                }}
              />
              <Button
                variant="secondary"
                onClick={async () => {
                  try {
                    const n = currency === t.currency ? credit : actual;
                    if (!/^\d+(\.\d{1,3})?$/.test(credit) || Number(credit) > Number(plain) || Number(credit) <= 0)
                      throw Error('Check credit against balance.');
                    if (!/^\d+(\.\d{1,2})?$/.test(n)) throw Error('Check amount.');
                    setQr(await QRCode.toDataURL(personalQr(phone, Number(n).toFixed(2)), { width: 500 }));
                    setNotice('');
                  } catch (e) {
                    setNotice(errorMessage(e));
                  }
                }}
              >
                {tr('Show my PayNow QR')}
              </Button>
              {qr && <img alt="Personal PayNow QR" className="mx-auto w-56" src={qr} />}
            </>
          )}
          <Button
            disabled={busy}
            needsNetwork
            onClick={async () => {
              const paid = currency === t.currency ? credit : actual;
              if (
                !confirm(
                  'Already received ' +
                    currency +
                    ' ' +
                    paid +
                    '? This credits ' +
                    t.currency +
                    ' ' +
                    credit +
                    ' and cannot be undone.',
                )
              )
                return;
              setBusy(true);
              try {
                await act('received:' + ref, '/trips/' + id + '/received', {
                  id: ref,
                  transfer: t.id,
                  from: t.fromUserId,
                  to: t.toUserId,
                  expected: t.amount,
                  amount: credit,
                  currency,
                  actual: paid,
                });
              } finally {
                setBusy(false);
              }
            }}
          >
            {tr('Record money received')}
          </Button>
        </>
      )}
      {!t.id && payer && <p>After paying, ask the recipient to confirm under Payment options.</p>}
      {t.id && (payer || t.toUserId === me.id) && (
        <>
          <p>Payment screenshot · visible only to the sender and recipient. Hide account details first.</p>
          {payer && me.supporter.active && (
            <label>
              Attach screenshot · Supporter
              <input
                type="file"
                accept="image/*"
                className="block w-full"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  try {
                    await api(proof, { method: 'PUT', body: await compressReceipt(file) });
                    setNotice('Screenshot saved.');
                  } catch (err) {
                    setNotice(errorMessage(err));
                  }
                }}
              />
            </label>
          )}
          {payer && !me.supporter.active && <p>Supporters can attach a payment screenshot.</p>}
          <Button
            variant="ghost"
            onClick={async () => {
              try {
                const r = await fetch('/api/v1' + proof, { cache: 'no-store' });
                if (!r.ok) throw Error('No screenshot available.');
                const url = URL.createObjectURL(await r.blob());
                window.open(url, '_blank', 'noopener');
                setTimeout(() => URL.revokeObjectURL(url), 60000);
              } catch (e) {
                setNotice(errorMessage(e));
              }
            }}
          >
            View screenshot
          </Button>
          {payer && (
            <Button
              variant="ghost"
              onClick={async () => {
                if (confirm('Remove your screenshot?'))
                  try {
                    await api(proof, { method: 'DELETE' });
                    setNotice('Removed.');
                  } catch (e) {
                    setNotice(errorMessage(e));
                  }
              }}
            >
              Remove screenshot
            </Button>
          )}
        </>
      )}
      <p role="status">{notice}</p>
    </details>
  );
}
