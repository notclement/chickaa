import { tr } from '../lib/language.ts';
import type {
  ExpenseListResponse,
  CreateExpenseRequest,
  Expense,
  ExpenseCategory,
  FxRateResponse,
  Member,
  RateChoice,
  SplitRequest,
  TripDetail,
} from '@chickaa/contracts';
import {
  buildExpense,
  CURRENCIES,
  CURRENCY_CODES,
  EXPENSE_CATEGORIES,
  formatAmount,
  formatPercent,
  isCurrencyCode,
  parsePercent,
  parseRate,
  seedFrom,
  suggestCategory,
  type CurrencyCode,
  type SplitInput,
} from '@chickaa/core';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useOnline } from '../offline/useOnline.ts';
import { queue } from '../components/Outbox.tsx';
import { Markup } from '../components/TravelTools.tsx';
import { Groups } from '../components/GroupTools.tsx';
import { BillClaims } from '../components/BillClaims.tsx';
import { VoiceEntry } from '../components/Voice.tsx';
import { dailyDates, quickEntry } from '../lib/quickEntry.ts';
import { ItemSplit } from '../components/ItemSplit.tsx';
import type { Scan } from '../lib/receipt.ts';
import { ReceiptScan } from '../components/ReceiptScan.tsx';
import { compressReceipt } from '../lib/compressImage.ts';
import { useFreshMe } from '../auth/useFreshMe.ts';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { api, ApiRequestError, errorMessage } from '../api/client.ts';
import { useMe } from '../auth/AuthContext.tsx';
import { CATEGORY } from '../lib/categories.ts';
import { money, normalizeAmountInput, todayLocal, tryParseAmount } from '../lib/money.ts';
import { useTrip } from '../lib/useTrip.ts';
import { useUnsavedChanges } from '../pwa/unsavedChanges.ts';
import { Avatar, Button, Card, ErrorState, FormError, Loading, ScreenTitle, SelectField, TextField } from '../ui/index.tsx';

type SplitType = SplitRequest['type'];
type RateMode = 'auto' | 'manual';

interface FormState {
  description: string;
  category: ExpenseCategory;
  /** The user picked a category themselves: stop suggesting one from the description. */
  categoryPicked: boolean;
  amount: string;
  currency: CurrencyCode;
  date: string;
  notes: string;
  multiPayer: boolean;
  payer: string;
  payerAmounts: Record<string, string>;
  splitType: SplitType;
  included: Record<string, boolean>;
  exact: Record<string, string>;
  percents: Record<string, string>;
  shares: Record<string, number>;
  rateMode: RateMode;
  manualRate: string;
}

const lastCurrencyKey = (tripId: string) => `chickaa.user.lastCurrency.${tripId}`;

function initialState(trip: TripDetail, me: string, existing?: Expense): FormState {
  const ids = trip.members.map((m) => m.userId);
  const all = <T,>(v: T) => Object.fromEntries(ids.map((id) => [id, v])) as Record<string, T>;
  if (!existing) {
    let currency = trip.baseCurrency as CurrencyCode;
    try {
      const last = localStorage.getItem(lastCurrencyKey(trip.id));
      if (last && isCurrencyCode(last)) currency = last;
    } catch {
      /* storage unavailable */
    }
    return {
      description: '',
      category: 'other',
      categoryPicked: false,
      amount: '',
      currency,
      date: todayLocal(),
      notes: '',
      multiPayer: false,
      payer: me,
      payerAmounts: all(''),
      splitType: 'equal',
      included: all(true),
      exact: all(''),
      percents: all(''),
      shares: all(1),
      rateMode: 'auto',
      manualRate: '',
    };
  }
  const cur = existing.currency as CurrencyCode;
  const fmt = (minor: string) => formatAmount(BigInt(minor), cur).replaceAll(',', '');
  const inSplit = new Map(existing.splits.map((s) => [s.userId, s]));
  return {
    description: existing.description,
    category: existing.category,
    categoryPicked: true,
    amount: fmt(existing.amount),
    currency: cur,
    date: existing.expenseDate,
    notes: existing.notes ?? '',
    multiPayer: existing.payers.length > 1,
    payer: existing.payers[0]?.userId ?? me,
    payerAmounts: { ...all(''), ...Object.fromEntries(existing.payers.map((p) => [p.userId, fmt(p.amount)])) },
    splitType: existing.splitType,
    included: Object.fromEntries(ids.map((id) => [id, inSplit.has(id)])),
    exact: { ...all(''), ...Object.fromEntries(existing.splits.map((s) => [s.userId, fmt(s.amount)])) },
    percents: {
      ...all(''),
      ...Object.fromEntries(existing.splits.filter((s) => s.percentBp).map((s) => [s.userId, formatPercent(s.percentBp!)])),
    },
    shares: { ...all(0), ...Object.fromEntries(existing.splits.map((s) => [s.userId, s.shares ?? 1])) },
    rateMode: existing.rateSource === 'manual' ? 'manual' : 'auto',
    manualRate: existing.rateSource === 'manual' ? existing.rate : '',
  };
}

/** Request body from the form. Throws a readable Error if something is missing. */
function toRequest(
  f: FormState,
  members: Member[],
  suggestion: FxRateResponse | null,
  baseCurrency: string,
  rateConfirmed = false,
): Omit<CreateExpenseRequest, 'clientId'> {
  const ids = members.map((m) => m.userId);
  const amount = normalizeAmountInput(f.amount);
  const payers = f.multiPayer
    ? ids
        .filter((id) => f.payerAmounts[id]?.trim())
        .map((id) => ({ userId: id, amount: normalizeAmountInput(f.payerAmounts[id]!) }))
    : [{ userId: f.payer, amount }];

  let split: SplitRequest;
  switch (f.splitType) {
    case 'equal':
      split = { type: 'equal', participants: ids.filter((id) => f.included[id]) };
      break;
    case 'exact':
      split = {
        type: 'exact',
        amounts: ids
          .filter((id) => f.exact[id]?.trim())
          .map((id) => ({ userId: id, amount: normalizeAmountInput(f.exact[id]!) })),
      };
      break;
    case 'percentage':
      split = {
        type: 'percentage',
        percents: ids.filter((id) => f.percents[id]?.trim()).map((id) => ({ userId: id, percent: f.percents[id]!.trim() })),
      };
      break;
    case 'shares':
      split = {
        type: 'shares',
        shares: ids.filter((id) => (f.shares[id] ?? 0) > 0).map((id) => ({ userId: id, shares: f.shares[id]! })),
      };
      break;
  }

  let rate: RateChoice | undefined;
  if (f.currency !== baseCurrency) {
    if (f.rateMode === 'manual')
      rate = { source: 'manual', value: f.manualRate.trim(), ...(rateConfirmed && { confirmed: true }) };
    else if (suggestion?.source === 'trip_fixed') rate = { source: 'trip_fixed' };
    else rate = { source: 'api' };
  }

  return {
    description: f.description.trim(),
    category: f.category,
    notes: f.notes.trim() || null,
    expenseDate: f.date,
    currency: f.currency,
    amount,
    rate,
    payers,
    split,
  };
}

/** Client-side preview with the same engine the server uses. */
function preview(f: FormState, members: Member[], rate: string | null, baseCurrency: string, clientId: string) {
  const total = tryParseAmount(f.amount, f.currency);
  if (!total || total <= 0n || !rate || !isCurrencyCode(baseCurrency)) return { ok: false as const, total };
  const req = toRequest(f, members, null, baseCurrency);
  try {
    let split: SplitInput;
    const s = req.split;
    if (s.type === 'exact')
      split = {
        type: 'exact',
        amounts: s.amounts.map((a) => ({ userId: a.userId, amount: tryParseAmount(a.amount, f.currency) ?? -1n })),
      };
    else if (s.type === 'percentage')
      split = {
        type: 'percentage',
        percents: s.percents.map((p) => ({ userId: p.userId, basisPoints: parsePercent(p.percent) })),
      };
    else split = s;
    const built = buildExpense({
      total,
      currency: f.currency,
      baseCurrency,
      rate: f.currency === baseCurrency ? '1' : rate,
      payers: req.payers.map((p) => ({ userId: p.userId, amount: tryParseAmount(p.amount, f.currency) ?? -1n })),
      split,
      seed: seedFrom(clientId),
    });
    return { ok: true as const, total, built };
  } catch (err) {
    return { ok: false as const, total, error: errorMessage(err) };
  }
}

export function NewExpenseScreen() {
  const { id } = useParams();
  const [params] = useSearchParams();
  const repeat = params.get('repeat');
  const [source, setSource] = useState<Expense>();
  const [error, setError] = useState<unknown>();
  useEffect(() => {
    if (!repeat) return;
    let current = true;
    api<Expense>('/expenses/' + encodeURIComponent(repeat)).then(
      (e) => {
        if (current) setSource(e);
      },
      (err) => {
        if (current) setError(err);
      },
    );
    return () => {
      current = false;
    };
  }, [repeat]);
  if (repeat && error) return <ErrorState message={errorMessage(error)} />;
  if (repeat && source?.id !== repeat) return <Loading />;
  if (repeat && source && (source.deleted || source.tripId !== id))
    return <ErrorState message="Choose an active expense from this trip." />;
  return <ExpenseFormLoader key={repeat ?? id} tripId={id!} repeat={repeat ? source : undefined} />;
}

export function EditExpenseScreen() {
  const { eid } = useParams();
  const [expense, setExpense] = useState<Expense>();
  const [error, setError] = useState<unknown>();
  useEffect(() => {
    api<Expense>(`/expenses/${eid}`).then(setExpense, setError);
  }, [eid]);
  if (error) return <ErrorState message={errorMessage(error)} />;
  if (!expense) return <Loading />;
  if (expense.deleted) return <ErrorState message="This expense was deleted." />;
  return <ExpenseFormLoader tripId={expense.tripId} existing={expense} />;
}

function ExpenseFormLoader({ tripId, existing, repeat }: { tripId: string; existing?: Expense; repeat?: Expense }) {
  const { trip, error, reload } = useTrip(tripId);
  if (error) return <ErrorState message={errorMessage(error)} onRetry={reload} />;
  if (!trip) return <Loading />;
  if (trip.status !== 'active') return <ErrorState message="This trip is completed, so expenses can’t be changed." />;
  return <ExpenseForm repeat={repeat} trip={trip} existing={existing} />;
}

function ExpenseForm({ trip, existing, repeat }: { trip: TripDetail; existing?: Expense; repeat?: Expense }) {
  const me = useMe();
  const navigate = useNavigate();
  useFreshMe();
  const online = useOnline();
  const [phrase, setPhrase] = useState(''),
    [end, setEnd] = useState(''),
    [hosted,setHosted]=useState(false),[frequency, setFrequency] = useState('daily');
  const key = 'chickaa.user.templates.' + me.id + '.' + trip.id;
  const [templates, setTemplates] = useState<FormState[]>(() => {
    try {
      return JSON.parse(localStorage.getItem(key) ?? '[]');
    } catch {
      return [];
    }
  });
  const [revision, setRevision] = useState<string>();
  const [scan, setScan] = useState<Scan>();
  const [itemizing, setItemizing] = useState(false);
  const [attachment, setAttachment] = useState<File>();
  const [savedId, setSavedId] = useState<string>();
  const [clientId] = useState(() => crypto.randomUUID());
  const initial = useMemo(() => {
    const state = initialState(trip, me.id, existing ?? repeat);
    return repeat ? { ...state, date: todayLocal(), rateMode: 'auto' as const, manualRate: '' } : state;
  }, [trip, me.id, existing, repeat]);
  const [duplicate, setDuplicate] = useState<Expense>();
  const [ack, setAck] = useState('');

  const [f, setF] = useState<FormState>(initial);
  const fingerprint = JSON.stringify([f.amount, f.currency, f.date, f.description.trim().toLowerCase()]);
  useEffect(() => {
    setDuplicate(undefined);
    setAck('');
  }, [fingerprint]);
  const [suggestion, setSuggestion] = useState<FxRateResponse | null>(null);
  const [rateError, setRateError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [uncertain, setUncertain] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [triedSubmit, setTriedSubmit] = useState(false);
  const [rateConfirmed, setRateConfirmed] = useState(false);
  const base = trip.baseCurrency;
  const foreign = f.currency !== base;
  const dirty = JSON.stringify(f) !== JSON.stringify(initial);
  useUnsavedChanges((dirty || !!attachment || busy) && !savedId);

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setF((s) => ({ ...s, [k]: v }));
  const setIn = <K extends 'payerAmounts' | 'exact' | 'percents' | 'included' | 'shares'>(
    k: K,
    uid: string,
    v: FormState[K][string],
  ) => setF((s) => ({ ...s, [k]: { ...s[k], [uid]: v } }));

  // Suggested exchange rate for the chosen currency + date.
  useEffect(() => {
    if (!foreign) {
      setSuggestion(null);
      setRateError(undefined);
      return;
    }
    if (existing && existing.currency === f.currency && existing.expenseDate === f.date && existing.rateSource !== 'manual') {
      setSuggestion({
        from: f.currency,
        to: base,
        rate: existing.rate,
        date: existing.rateDate,
        source: existing.rateSource === 'trip_fixed' ? 'trip_fixed' : 'api',
        provider: null,
      });
      return;
    }
    let cancelled = false;
    setSuggestion(null);
    setRateError(undefined);
    api<FxRateResponse>(`/trips/${trip.id}/fx-rate?currency=${f.currency}&date=${f.date}`).then(
      (r) => !cancelled && setSuggestion(r),
      (e) => {
        if (cancelled) return;
        setRateError(errorMessage(e));
        setF((s) => ({ ...s, rateMode: 'manual' }));
      },
    );
    return () => {
      cancelled = true;
    };
  }, [foreign, f.currency, f.date, trip.id, base, existing]);

  const effectiveRate = !foreign
    ? '1'
    : f.rateMode === 'manual'
      ? isValidRate(f.manualRate)
        ? f.manualRate
        : null
      : (suggestion?.rate ?? null);
  // Sanity check for typed rates (test report U2).
  const offBy =
    foreign && f.rateMode === 'manual' && suggestion && isValidRate(f.manualRate)
      ? rateOffBy(f.manualRate, suggestion.rate)
      : null;
  const rateSuspicious = offBy !== null && offBy > 1.2;
  // Soft date warnings (test report U3).
  const dateWarning =
    f.date > todayLocal()
      ? 'This date is in the future.'
      : (trip.startDate && f.date < trip.startDate) || (trip.endDate && f.date > trip.endDate)
        ? 'This date is outside the trip’s dates.'
        : null;
  const pv = preview(f, trip.members, effectiveRate, base, existing?.clientId ?? clientId);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    if (itemizing) return setError('Apply or discard your item split first.');
    setTriedSubmit(true);
    setError(undefined);
    setUncertain(false);
    if (!f.description.trim()) return setError(tr('What was it for?'));
    if (!pv.ok) return setError(pv.error ?? (pv.total ? 'Check the exchange rate' : 'Enter the amount'));
    if (rateSuspicious && !rateConfirmed)
      return setError('Please confirm the exchange rate (it’s very different from the rate for that date).');
    setBusy(true);
    try {
      const dates = !existing ? dailyDates(f.date, end, frequency) : [];
      if (!online && !existing) {
        if (revision) throw Error('Reconnect to confirm shared selections.');
        if (attachment || dates.length) throw Error('Remove photos and repeats to queue offline.');
        const req = toRequest(f, trip.members, suggestion, base, rateSuspicious && rateConfirmed);
        queue(me.id, trip.id, { ...req, clientId });
        navigate('/trips/' + trip.id, { replace: true });
        return;
      }
      if (!existing && !uncertain && ack !== fingerprint) {
        const { expenses } = await api<ExpenseListResponse>('/trips/' + trip.id + '/expenses');
        const match = expenses.find(
          (row) =>
            row.clientId !== clientId &&
            row.currency === f.currency &&
            row.expenseDate === f.date &&
            BigInt(row.amount) === pv.total &&
            row.description.trim().toLowerCase() === f.description.trim().toLowerCase(),
        );
        if (match) {
          setDuplicate(match);
          setBusy(false);
          return;
        }
      }
      const req = toRequest(f, trip.members, suggestion, base, rateSuspicious && rateConfirmed);
      let saved: Expense;
      if (existing) {
        saved = await api<Expense>(`/expenses/${existing.id}`, { method: 'PUT', json: { ...req, version: existing.version } });
      } else {
        saved = await api<Expense>(`/trips/${trip.id}/expenses`, {
          method: 'POST',
          headers: {...(revision ? { 'X-Receipt-Revision': revision } : {}),...(dates.length&&hosted?{'X-Cloud-Dates':dates.join(',')}:{})},
          json: { ...req, clientId },
        });
        if (dates.length&&!hosted) {
          try {
            queue(me.id, trip.id, { ...req, clientId }, dates);
          } catch {
            window.alert('The first expense is saved, but storage is full. Repeats were not scheduled.');
          }
        }
        try {
          localStorage.setItem(lastCurrencyKey(trip.id), f.currency);
        } catch {
          /* ignore */
        }
      }
      if (attachment) {
        try {
          const image = await compressReceipt(attachment);
          await api('/expenses/' + saved.id + '/receipt', {
            method: 'PUT',
            body: image,
            headers: { 'Content-Type': image.type },
          });
        } catch {
          setSavedId(saved.id);
          setBusy(false);
          return;
        }
      }
      navigate(`/trips/${trip.id}`, { replace: true });
    } catch (err) {
      setBusy(false);
      if (err instanceof ApiRequestError && err.isNetwork) {
        // The request may have reached the server. Retrying is safe: the same clientId can't save twice.
        setUncertain(true);
      } else if (err instanceof ApiRequestError && err.status === 409 && existing) {
        setConflict(true);
        setError(err.message);
      } else {
        setError(errorMessage(err));
      }
    }
  };

  if (savedId)
    return (
      <Card>
        <p>Expense saved. The photo upload failed. Open the expense to add just the photo.</p>
        <Button onClick={() => navigate('/expenses/' + savedId, { replace: true })}>Open saved expense</Button>
      </Card>
    );
  const totalMinor = pv.total ?? null;
  const shareOf = (uid: string) => (pv.ok ? pv.built.splits.find((s) => s.userId === uid) : undefined);

  return (
    <>
      <ScreenTitle
        title={existing ? tr('Edit expense') : tr('Add expense')}
        subtitle={trip.name}
        back={existing ? `/expenses/${existing.id}` : `/trips/${trip.id}`}
      />
      {!existing && (
        <BillClaims
          trip={trip}
          apply={(fields, rev) => {
            setRevision(rev);
            setItemizing(false);
            if (isCurrencyCode(fields.currency))
              setF({ ...initialState(trip, me.id), ...fields, currency: fields.currency, splitType: 'exact' });
          }}
        />
      )}
      {revision && (
        <p className="my-2 text-sm">
          Saving closes this shared receipt.{' '}
          <button className="underline" onClick={() => setRevision(undefined)}>
            Detach
          </button>
        </p>
      )}
      {!existing && (
        <details className="mb-3 rounded-2xl bg-white p-4">
          <summary className="cursor-pointer font-semibold">{tr('Quick entry, templates & repeats')}</summary>
          <VoiceEntry fill={setPhrase} />
          <TextField
            label={tr('Describe an equal split')}
            placeholder={me.displayName + ' paid 3500 yen for dinner'}
            value={phrase}
            onChange={(e) => setPhrase(e.target.value)}
          />
          <Button
            variant="ghost"
            onClick={() => {
              const entry = quickEntry(phrase, trip.members, base as CurrencyCode);
              if (!entry) return setError('Use a unique member name, e.g. Alice paid 20 SGD for lunch');
              setError(undefined);
              setF({ ...initialState(trip, me.id), ...entry, category: suggestCategory(entry.description) ?? 'other' });
            }}
          >
            {tr('Fill expense for review')}
          </Button>
          <p className="text-sm">Templates on this device</p>
          {templates.map((t, i) => (
            <div key={i}>
              <Button variant="ghost" onClick={() => setF({ ...t, date: todayLocal() })}>
                {t.description} · {t.currency} {t.amount}
              </Button>
              <Button
                variant="ghost"
                onClick={() => {
                  const next = templates.filter((_, j) => i !== j);
                  localStorage.setItem(key, JSON.stringify(next));
                  setTemplates(next);
                }}
              >
                {tr('Remove')}
              </Button>
            </div>
          ))}
          <Button
            variant="secondary"
            disabled={!f.description.trim() || !pv.ok}
            onClick={() => {
              try {
                const next = [f, ...templates];
                localStorage.setItem(key, JSON.stringify(next));
                setTemplates(next);
              } catch {
                setError('No storage available');
              }
            }}
          >
            {tr('Save current form as template')}
          </Button>
          <SelectField label="Repeat interval" value={frequency} onChange={(e) => setFrequency(e.target.value)}>
            <option value="daily">Daily</option>
            <option value="weekly">Weekly</option>
            <option value="monthly">Monthly</option>
          </SelectField>
          <TextField
            label="Repeat through"
            type="date"
            value={end}
            onChange={(e) => setEnd(e.target.value)}
            hint="Optional. Up to 90 more entries. Local repeats run on this device and clear on logout."
          />
          {me.supporter.active&&end&&<label className="block py-3 text-sm"><input type="checkbox" checked={hosted} onChange={e=>setHosted(e.target.checked)}/> Schedule on server · Supporter. Uses Singapore dates and the original split. Continues after logout. Manage on the trip page.</label>}
        </details>
      )}
      {end && (
        <p>
          {frequency==='daily'?'Daily':frequency==='weekly'?'Weekly':'Monthly'} through {end} · {f.currency} {f.amount} per entry
        </p>
      )}
      {repeat && (
        <p className="mb-3 text-sm">New copy with today’s date. Check the payers, split and current rate before saving.</p>
      )}
      {!busy && !itemizing && (
        <ReceiptScan tripId={trip.id}
          current={f}
          hasPhoto={!!existing?.receiptVersion}
          onApply={(r, photo) => {
            setScan(r);
            setAttachment(photo);
            setRateConfirmed(false);
            setF((old) => ({
              ...old,
              amount: r.amount ?? old.amount,
              description: r.description ?? old.description,
              category: old.categoryPicked ? old.category : r.category ?? (r.description && suggestCategory(r.description) || old.category),
              date: r.date ?? old.date,
              currency: r.currency ?? old.currency,
              ...(r.currency && r.currency !== old.currency ? { rateMode: 'auto' as const, manualRate: '' } : {}),
            }));
          }}
        />
      )}
      {attachment && (
        <Button variant="ghost" type="button" onClick={() => setAttachment(undefined)}>
          Remove pending photo
        </Button>
      )}
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Card>
          <div className="grid grid-cols-[1fr_auto] gap-3">
            <TextField
              label={tr('Amount')}
              inputMode="decimal"
              placeholder={CURRENCIES[f.currency].decimals ? '0.00' : '0'}
              value={f.amount}
              onChange={(e) => set('amount', e.target.value)}
              autoFocus={!existing}
              className="[&_input]:text-2xl [&_input]:font-extrabold"
            />
            <SelectField
              label={tr('Currency')}
              value={f.currency}
              onChange={(e) => set('currency', e.target.value as CurrencyCode)}
              className="w-28"
            >
              {CURRENCY_CODES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </SelectField>
          </div>
          <TextField
            className="mt-3"
            label={tr('What was it for?')}
            placeholder="Dinner at Jimbaran"
            value={f.description}
            onChange={(e) => {
              const description = e.target.value;
              setF((s) => ({
                ...s,
                description,
                category: s.categoryPicked ? s.category : (suggestCategory(description) ?? 'other'),
              }));
            }}
            maxLength={80}
          />
          <fieldset className="mt-3">
            <legend className="mb-1.5 text-sm font-semibold text-ink-700">Category</legend>
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Category">
              {EXPENSE_CATEGORIES.map((c) => (
                <button
                  key={c}
                  type="button"
                  role="radio"
                  aria-checked={f.category === c}
                  onClick={() => setF((s) => ({ ...s, category: c, categoryPicked: true }))}
                  className={`min-h-11 rounded-full px-3 text-sm font-semibold ring-1 ${f.category === c ? 'bg-ink-900 text-cream ring-ink-900' : 'bg-white ring-ink-900/10'}`}
                >
                  <span aria-hidden>{CATEGORY[c].emoji}</span> {CATEGORY[c].label}
                </button>
              ))}
            </div>
          </fieldset>
          <TextField
            className="mt-3"
            label={tr('Date')}
            type="date"
            value={f.date}
            onChange={(e) => set('date', e.target.value || todayLocal())}
          />
          {dateWarning && (
            <p className="mt-1.5 text-sm font-medium text-tangerine-700" data-testid="date-warning">
              ⚠︎ {dateWarning} Still OK to save.
            </p>
          )}
          {foreign && suggestion && (
            <Markup
              rate={suggestion.rate}
              apply={(v) => {
                setRateConfirmed(false);
                setF({ ...f, rateMode: 'manual', manualRate: v });
              }}
            />
          )}
          {foreign && (
            <RateBox
              f={f}
              base={base}
              suggestion={suggestion}
              rateError={rateError}
              setMode={(m) => set('rateMode', m)}
              setManual={(v) => set('manualRate', v)}
              converted={pv.ok ? money(pv.built.baseTotal, base) : null}
            />
          )}
          {rateSuspicious && suggestion && (
            <label className="mt-2 flex items-start gap-3 rounded-2xl bg-owes/10 px-4 py-3 text-sm" data-testid="rate-warning">
              <input
                type="checkbox"
                checked={rateConfirmed}
                onChange={(e) => setRateConfirmed(e.target.checked)}
                className="mt-0.5 size-5 accent-tangerine-500"
              />
              <span>
                <b>
                  This rate is {offBy! >= 10 ? `${Math.round(offBy!)}×` : `${Math.round((offBy! - 1) * 100)}%`} away from the rate
                  for {suggestion.date}
                </b>{' '}
                (1 {f.currency} = {suggestion.rate} {base}).
                {pv.ok ? ` It makes this expense ${money(pv.built.baseTotal, base)}.` : ''} Tick if that’s right.
              </span>
            </label>
          )}
        </Card>

        <Card>
          <div className="flex items-center justify-between">
            <h2 className="font-bold">{tr('Paid by')}</h2>
            <button
              type="button"
              className="rounded-xl px-2 py-1 text-sm font-semibold text-tangerine-600"
              onClick={() => set('multiPayer', !f.multiPayer)}
            >
              {f.multiPayer ? tr('One person') : tr('Several people')}
            </button>
          </div>
          {!f.multiPayer ? (
            <div className="mt-3 flex flex-wrap gap-2" role="radiogroup" aria-label="Who paid">
              {trip.members.map((m) => (
                <Chip
                  key={m.userId}
                  selected={f.payer === m.userId}
                  onClick={() => set('payer', m.userId)}
                  label={m.userId === me.id ? tr('You') : m.displayName}
                  avatarName={m.displayName}
                  id={m.userId}
                  role="radio"
                />
              ))}
            </div>
          ) : (
            <PerPerson
              members={trip.members}
              me={me.id}
              values={f.payerAmounts}
              onChange={(uid, v) => setIn('payerAmounts', uid, v)}
              suffix={f.currency}
              remaining={remaining(
                totalMinor,
                trip.members.map((m) => f.payerAmounts[m.userId] ?? ''),
                f.currency,
              )}
            />
          )}
        </Card>

        <Card>
          <h2 className="font-bold">{tr('Split')}</h2>
          {!itemizing && (
            <Groups
              id={trip.id}
              apply={(ids) =>
                setF({
                  ...f,
                  splitType: 'equal',
                  included: Object.fromEntries(trip.members.map((m) => [m.userId, ids.includes(m.userId)])),
                })
              }
            />
          )}
          {itemizing ? (
            <ItemSplit
              tripId={trip.id}
              description={f.description}
              members={trip.members}
              currency={f.currency}
              total={totalMinor}
              seed={seedFrom(existing?.clientId ?? clientId)}
              scan={scan}
              cancel={() => {
                setItemizing(false);
                setError(undefined);
              }}
              apply={(exact) => {
                setF((old) => ({ ...old, splitType: 'exact', exact }));
                setItemizing(false);
                setError(undefined);
              }}
            />
          ) : (
            <Button type="button" variant="secondary" className="mt-3" block onClick={() => setItemizing(true)}>
              {tr('Split by item')}
              {scan?.lines.length ? ' · ' + scan.lines.length + ' detected' : ''}
            </Button>
          )}
          <div className="mt-3 grid grid-cols-4 gap-1 rounded-2xl bg-ink-900/5 p-1" role="tablist" aria-label="Split method">
            {(
              [
                ['equal', tr('Equally')],
                ['exact', tr('Amounts')],
                ['percentage', '%'],
                ['shares', tr('Shares')],
              ] as const
            ).map(([t, label]) => (
              <button
                key={t}
                type="button"
                role="tab"
                aria-selected={f.splitType === t}
                onClick={() => set('splitType', t)}
                className={`min-h-10 rounded-xl text-sm font-bold ${f.splitType === t ? 'bg-white shadow-sm' : 'text-ink-500'}`}
              >
                {label}
              </button>
            ))}
          </div>

          {f.splitType === 'equal' && (
            <ul className="mt-3 divide-y divide-ink-900/5">
              {trip.members.map((m) => (
                <li key={m.userId}>
                  <label className="flex min-h-12 items-center gap-3 py-1">
                    <input
                      type="checkbox"
                      checked={!!f.included[m.userId]}
                      onChange={(e) => setIn('included', m.userId, e.target.checked)}
                      className="size-5 accent-tangerine-500"
                    />
                    <Avatar name={m.displayName} id={m.userId} size="sm" />
                    <span className="flex-1 font-semibold">{m.userId === me.id ? tr('You') : m.displayName}</span>
                    <ShareHint share={shareOf(m.userId)} base={base} />
                  </label>
                </li>
              ))}
            </ul>
          )}

          {f.splitType === 'exact' && (
            <PerPerson
              members={trip.members}
              me={me.id}
              values={f.exact}
              onChange={(uid, v) => setIn('exact', uid, v)}
              suffix={f.currency}
              remaining={remaining(
                totalMinor,
                trip.members.map((m) => f.exact[m.userId] ?? ''),
                f.currency,
              )}
            />
          )}

          {f.splitType === 'percentage' && (
            <PerPerson
              members={trip.members}
              me={me.id}
              values={f.percents}
              onChange={(uid, v) => setIn('percents', uid, v)}
              suffix="%"
              remaining={percentRemaining(trip.members.map((m) => f.percents[m.userId] ?? ''))}
              hintFor={(uid) => <ShareHint share={shareOf(uid)} base={base} />}
            />
          )}

          {f.splitType === 'shares' && (
            <ul className="mt-3 divide-y divide-ink-900/5">
              {trip.members.map((m) => {
                const n = f.shares[m.userId] ?? 0;
                return (
                  <li key={m.userId} className="flex min-h-12 items-center gap-3 py-1">
                    <Avatar name={m.displayName} id={m.userId} size="sm" />
                    <span className="flex-1 font-semibold">
                      {m.userId === me.id ? tr('You') : m.displayName}
                      <span className="block text-xs font-normal">
                        <ShareHint share={shareOf(m.userId)} base={base} />
                      </span>
                    </span>
                    <div className="flex items-center gap-1">
                      <StepButton
                        label={`Fewer shares for ${m.displayName}`}
                        onClick={() => setIn('shares', m.userId, Math.max(0, n - 1))}
                      >
                        −
                      </StepButton>
                      <span className="w-8 text-center font-bold tabular-nums" aria-label={`${m.displayName} shares`}>
                        {n}
                      </span>
                      <StepButton
                        label={`More shares for ${m.displayName}`}
                        onClick={() => setIn('shares', m.userId, Math.min(1000, n + 1))}
                      >
                        ＋
                      </StepButton>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card>
          <label htmlFor="exp-notes" className="mb-1.5 block text-sm font-semibold text-ink-700">
            {tr('Notes (optional)')}
          </label>
          <textarea
            id="exp-notes"
            rows={2}
            maxLength={500}
            value={f.notes}
            onChange={(e) => set('notes', e.target.value)}
            className="block w-full rounded-2xl border-0 bg-white px-4 py-3 ring-1 ring-ink-900/10 focus:ring-2 focus:ring-tangerine-500 focus:outline-none"
          />
        </Card>

        {triedSubmit && !pv.ok && pv.error && <FormError message={pv.error} />}
        {duplicate && (
          <Card>
            <p role="alert" className="font-bold">
              Possible duplicate expense
            </p>
            <a className="underline" href={'/expenses/' + duplicate.id} target="_blank" rel="noreferrer">
              {duplicate.description} · {money(duplicate.amount, duplicate.currency)}
            </a>
            <p className="my-2 text-sm">The description, date and amount match. Is this a separate purchase?</p>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setAck(fingerprint);
                setDuplicate(undefined);
              }}
            >
              Yes, allow another
            </Button>
          </Card>
        )}
        <FormError message={error} />
        {conflict && existing && (
          <Button type="button" variant="secondary" block onClick={() => window.location.reload()}>
            Load the latest version
          </Button>
        )}
        {uncertain && (
          <div role="alert" className="rounded-2xl bg-sun-300/50 px-4 py-3 text-sm font-semibold">
            Not sure it saved: the connection dropped. Tap Save again. It won’t be added twice.
          </div>
        )}
        <div className="sticky bottom-safe z-10">
          <Button
            type="submit"
            disabled={itemizing}
            block
            loading={busy}
            needsNetwork={!!existing || me.disabled}
            className="shadow-lg"
          >
            {!online && !existing
              ? tr('Queue expense')
              : uncertain
                ? 'Try saving again'
                : existing
                  ? tr('Save changes')
                  : pv.ok
                    ? `${tr('Save')} · ${money(pv.built.total, f.currency)}`
                    : tr('Save expense')}
          </Button>
        </div>
      </form>
    </>
  );
}

/**
 * How far a typed rate is from the suggested one, as a factor ≥ 1 (exact: no floats needed beyond
 * the final display). Used to ask "are you sure?" when it's more than 20% off (test report U2).
 */
export function rateOffBy(typed: string, reference: string): number | null {
  try {
    const a = parseRate(typed);
    const b = parseRate(reference);
    const left = a.num * 10n ** BigInt(b.scale);
    const right = b.num * 10n ** BigInt(a.scale);
    const big = left > right ? left : right;
    const small = left > right ? right : left;
    return Number((big * 1000n) / small) / 1000;
  } catch {
    return null;
  }
}

function isValidRate(s: string) {
  try {
    parseRate(s);
    return true;
  } catch {
    return false;
  }
}

function remaining(total: bigint | null, values: string[], currency: CurrencyCode): { text: string; ok: boolean } | null {
  if (!total) return null;
  let sum = 0n;
  for (const v of values) if (v.trim()) sum += tryParseAmount(v, currency) ?? 0n;
  const left = total - sum;
  if (left === 0n) return { text: '✓ Adds up', ok: true };
  return left > 0n
    ? { text: `${money(left, currency)} left to assign`, ok: false }
    : { text: `${money(-left, currency)} too much`, ok: false };
}

function percentRemaining(values: string[]): { text: string; ok: boolean } {
  let bp = 0;
  for (const v of values) {
    if (!v.trim()) continue;
    try {
      bp += parsePercent(v);
    } catch {
      /* shown on submit */
    }
  }
  const left = 10_000 - bp;
  if (left === 0) return { text: '✓ 100%', ok: true };
  return left > 0
    ? { text: `${formatPercent(left)}% left`, ok: false }
    : { text: `${formatPercent(-left)}% too much`, ok: false };
}

function RateBox(props: {
  f: FormState;
  base: string;
  suggestion: FxRateResponse | null;
  rateError: string | undefined;
  setMode: (m: RateMode) => void;
  setManual: (v: string) => void;
  converted: string | null;
}) {
  const { f, base, suggestion } = props;
  return (
    <div className="mt-3 rounded-2xl bg-cream p-3 ring-1 ring-ink-900/10" data-testid="rate-box">
      {f.rateMode === 'auto' ? (
        suggestion ? (
          <p className="text-sm">
            <b>
              1 {f.currency} = {suggestion.rate} {base}
            </b>
            <span className="block text-ink-500">
              {suggestion.source === 'trip_fixed'
                ? 'Trip’s fixed rate'
                : `Daily rate for ${suggestion.date}${suggestion.provider ? ` · ${suggestion.provider}` : ''}`}
            </span>
          </p>
        ) : (
          <p className="text-sm text-ink-500">Getting today’s rate…</p>
        )
      ) : (
        <>
          {props.rateError && <p className="mb-2 text-sm font-medium text-owes">{props.rateError}</p>}
          <TextField
            label={`1 ${f.currency} = ? ${base}`}
            inputMode="decimal"
            placeholder="Enter rate"
            value={f.manualRate}
            onChange={(e) => props.setManual(e.target.value)}
            hint="The rate you actually got, e.g. from your bank app"
          />
        </>
      )}
      <div className="mt-2 flex items-center justify-between gap-2">
        <span className="text-sm font-bold" data-testid="converted">
          {props.converted ? `≈ ${props.converted}` : ''}
        </span>
        <button
          type="button"
          className="rounded-xl px-2 py-1 text-sm font-semibold text-tangerine-600"
          onClick={() => props.setMode(f.rateMode === 'auto' ? 'manual' : 'auto')}
        >
          {f.rateMode === 'auto' ? 'Use my own rate' : suggestion ? 'Use suggested rate' : ''}
        </button>
      </div>
    </div>
  );
}

function PerPerson(props: {
  members: Member[];
  me: string;
  values: Record<string, string>;
  onChange: (uid: string, v: string) => void;
  suffix: string;
  remaining: { text: string; ok: boolean } | null;
  hintFor?: (uid: string) => React.ReactNode;
}) {
  return (
    <div className="mt-3">
      <ul className="space-y-2">
        {props.members.map((m) => (
          <li key={m.userId} className="flex items-center gap-3">
            <Avatar name={m.displayName} id={m.userId} size="sm" />
            <span className="min-w-0 flex-1 truncate font-semibold">
              {m.userId === props.me ? tr('You') : m.displayName}
              {props.hintFor && <span className="block text-xs font-normal">{props.hintFor(m.userId)}</span>}
            </span>
            <div className="flex w-36 items-center gap-1">
              <input
                aria-label={`${m.displayName} ${props.suffix === '%' ? 'percent' : 'amount'}`}
                inputMode="decimal"
                value={props.values[m.userId] ?? ''}
                onChange={(e) => props.onChange(m.userId, e.target.value)}
                placeholder="0"
                className="min-h-11 w-full rounded-xl border-0 bg-white px-3 text-right ring-1 ring-ink-900/10 focus:ring-2 focus:ring-tangerine-500 focus:outline-none"
              />
              <span className="w-9 text-xs font-semibold text-ink-500">{props.suffix}</span>
            </div>
          </li>
        ))}
      </ul>
      {props.remaining && (
        <p
          className={`mt-2 text-right text-sm font-semibold ${props.remaining.ok ? 'text-owed' : 'text-tangerine-700'}`}
          data-testid="remaining"
        >
          {props.remaining.text}
        </p>
      )}
    </div>
  );
}

function ShareHint({ share, base }: { share?: { original: bigint; base: bigint } | undefined; base: string }) {
  if (!share) return null;
  return <span className="text-sm text-ink-500 tabular-nums">{money(share.base, base)}</span>;
}

function Chip({
  selected,
  onClick,
  label,
  avatarName,
  id,
  role,
}: {
  selected: boolean;
  onClick: () => void;
  label: string;
  avatarName: string;
  id: string;
  role?: string;
}) {
  return (
    <button
      type="button"
      role={role}
      aria-checked={selected}
      onClick={onClick}
      className={`inline-flex min-h-11 items-center gap-2 rounded-full py-1 pl-1 pr-4 text-sm font-semibold ring-1 ${
        selected ? 'bg-tangerine-500 text-white ring-tangerine-500' : 'bg-white text-ink-900 ring-ink-900/10'
      }`}
    >
      <Avatar name={avatarName} id={id} size="sm" />
      {label}
    </button>
  );
}

function StepButton({ children, onClick, label }: { children: React.ReactNode; onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      onClick={onClick}
      className="grid size-10 place-items-center rounded-full bg-ink-900/5 text-lg font-bold active:bg-ink-900/10"
    >
      {children}
    </button>
  );
}
