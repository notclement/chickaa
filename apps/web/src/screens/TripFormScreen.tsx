import {tr} from '../lib/language.ts';
import { plainAmount } from '../lib/tripStats.ts';
import { tryParseAmount } from '../lib/money.ts';
import type { CurrencyCode } from '@chickaa/core';
import type { TripDetail } from '@chickaa/contracts';
import { CURRENCIES, CURRENCY_CODES } from '@chickaa/core';
import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router';
import { api, ApiRequestError, errorMessage, patch, post } from '../api/client.ts';
import { DeleteTripCard } from '../components/DeleteTripCard.tsx';
import { TripRatesCard } from '../components/TripRatesCard.tsx';
import { useUnsavedChanges } from '../pwa/unsavedChanges.ts';
import { Button, Card, ErrorState, FormError, Loading, ScreenTitle, SelectField, TextField } from '../ui/index.tsx';

interface FormState {
  name: string;
  budget: string;
  baseCurrency: string;
  description: string;
  startDate: string;
  endDate: string;
}

const EMPTY: FormState = { name: '', budget: '', baseCurrency: 'SGD', description: '', startDate: '', endDate: '' };

export function CreateTripScreen() {
  const navigate = useNavigate();
  return (
    <>
      <ScreenTitle title={tr("New trip")} subtitle={tr("You can invite friends right after.")} back="/" />
      <TripForm
        initial={EMPTY}
        submitLabel={tr("Create trip")}
        onSubmit={async (f) => {
          const trip = await post<TripDetail>('/trips', toPayload(f));
          navigate(`/trips/${trip.id}`, { replace: true });
        }}
      />
    </>
  );
}

export function EditTripScreen() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [trip, setTrip] = useState<TripDetail>();
  const [error, setError] = useState<unknown>();

  useEffect(() => {
    api<TripDetail>(`/trips/${id}`).then(setTrip, setError);
  }, [id]);

  if (error) return <ErrorState message={errorMessage(error)} />;
  if (!trip) return <Loading />;
  if (trip.myRole !== 'owner') return <ErrorState message="Only the trip owner can edit trip settings." />;

  return (
    <>
      <ScreenTitle title={tr("Trip settings")} back={`/trips/${id}`} />
      <TripForm
        initial={{
          name: trip.name,
          budget: trip.budget ? plainAmount(trip.budget, trip.baseCurrency) : '',
          baseCurrency: trip.baseCurrency,
          description: trip.description ?? '',
          startDate: trip.startDate ?? '',
          endDate: trip.endDate ?? '',
        }}
        submitLabel={tr("Save changes")}
        currencyHint="Can’t be changed once expenses have been added."
        onSubmit={async (f) => {
          await patch<TripDetail>(`/trips/${id}`, toPayload(f));
          navigate(`/trips/${id}`, { replace: true });
        }}
      />
      <div className="mt-4">
        <TripRatesCard tripId={trip.id} baseCurrency={trip.baseCurrency} />
      </div>
      <div className="mt-4">
        <DeleteTripCard trip={trip} />
      </div>
    </>
  );
}

function toPayload(f: FormState) {
  const budget = tryParseAmount(f.budget, f.baseCurrency as CurrencyCode);
  if (f.budget.trim() && (!budget || budget < 0n || budget >= 10n ** 13n)) throw new Error('Enter a positive budget in the base currency.');
  return {
    name: f.name,
    budget: budget?.toString() ?? null,
    baseCurrency: f.baseCurrency,
    description: f.description || null,
    startDate: f.startDate || null,
    endDate: f.endDate || null,
  };
}

function TripForm({
  initial,
  submitLabel,
  currencyHint = 'All balances and the final settle-up are calculated in this currency.',
  onSubmit,
}: {
  initial: FormState;
  submitLabel: string;
  currencyHint?: string;
  onSubmit: (f: FormState) => Promise<void>;
}) {
  const [form, setForm] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [fields, setFields] = useState<Record<string, string>>({});
  const dirty = JSON.stringify(form) !== JSON.stringify(initial);
  useUnsavedChanges(dirty && !busy);

  const set = (k: keyof FormState) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) =>
    setForm({ ...form, [k]: e.target.value });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(undefined);
    setFields({});
    try {
      await onSubmit(form);
    } catch (err) {
      const f = err instanceof ApiRequestError ? err.fields : {};
      setFields(f);
      setError(Object.keys(f).length ? undefined : errorMessage(err));
      setBusy(false);
    }
  };

  return (
    <Card>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <TextField
          label={tr("Trip name")}
          placeholder="Bali 2027"
          value={form.name}
          onChange={set('name')}
          error={fields.name}
          maxLength={60}
          autoFocus={!initial.name}
        />
        <SelectField
          label={tr("Base currency")}
          value={form.baseCurrency}
          onChange={(e) => setForm({ ...form, baseCurrency: e.target.value, budget: '' })}
          hint={currencyHint}
          error={fields.baseCurrency}
        >
          {CURRENCY_CODES.map((c) => (
            <option key={c} value={c}>
              {c} · {CURRENCIES[c].name}
            </option>
          ))}
        </SelectField>
        <TextField
          label={'Trip budget (' + form.baseCurrency + ', optional)'}
          value={form.budget}
          onChange={set('budget')}
          inputMode="decimal"
          error={fields.budget}
          hint="Everyone in the trip can see this. Changing the base currency clears it."
        />
        <div className="grid grid-cols-2 gap-3">
          <TextField label={tr("Start (optional)")} type="date" value={form.startDate} onChange={set('startDate')} error={fields.startDate} />
          <TextField
            label={tr("End (optional)")}
            type="date"
            value={form.endDate}
            min={form.startDate || undefined}
            onChange={set('endDate')}
            error={fields.endDate}
          />
        </div>
        <div>
          <label htmlFor="trip-desc" className="mb-1.5 block text-sm font-semibold text-ink-700">
            Description (optional)
          </label>
          <textarea
            id="trip-desc"
            rows={3}
            maxLength={500}
            value={form.description}
            onChange={set('description')}
            placeholder="Beach, temples, too much nasi goreng"
            className="block w-full rounded-2xl border-0 bg-white px-4 py-3 ring-1 ring-ink-900/10 placeholder:text-ink-500/60 focus:ring-2 focus:ring-tangerine-500 focus:outline-none"
          />
        </div>
        <FormError message={error} />
        <Button type="submit" block loading={busy} disabled={!form.name.trim()}>
          {submitLabel}
        </Button>
      </form>
    </Card>
  );
}
