import {tr} from '../lib/language.ts';
import { ChevronRight, Link2, Plane, Plus } from 'lucide-react';
import {Annual} from '../components/TravelTools.tsx';
import { TravelArt } from '../components/TravelArt.tsx';
import type { TripListResponse, TripSummary } from '@chickaa/contracts';
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { api, errorMessage } from '../api/client.ts';
import { useApi } from '../api/useApi.ts';
import { useMe } from '../auth/AuthContext.tsx';
import { InstallCard } from '../components/InstallCard.tsx';
import { extractInviteToken, formatDateRange } from '../lib/format.ts';
import { prefetchTrips } from '../offline/prefetch.ts';
import { Badge, Button, ButtonLink, Card, ErrorState, Loading, TextField } from '../ui/index.tsx';

export function MyTripsScreen() {
  const me = useMe();
  const { data, error, loading, reload } = useApi(() => api<TripListResponse>('/trips'), []);
  const trips = data?.trips ?? [];
  const active = trips.filter((t) => t.status === 'active');
  const done = trips.filter((t) => t.status !== 'active');
  useEffect(() => {
    if (data?.trips.length) void prefetchTrips(data.trips);
  }, [data]);

  return (
    <div className="space-y-6 pt-6">
      <div>
        <p className="text-sm font-semibold text-ink-500">Hi {me.displayName}</p>
        <h1 className="text-[2.125rem] font-bold tracking-tight">{tr("My trips")}</h1>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <ButtonLink to="/trips/new" needsNetwork><Plus aria-hidden size={20} /> {tr("New trip")}</ButtonLink>
        <JoinByLinkButton />
      </div>

      {loading && !data ? (
        <Loading label="Loading trips…" />
      ) : error ? (
        <ErrorState message={errorMessage(error)} onRetry={reload} />
      ) : trips.length === 0 ? (
        <Card className="text-center">
          <TravelArt className="mx-auto w-48 max-w-full text-tangerine-600" />
          <h2 className="mt-2 font-bold">{tr("No trips yet")}</h2>
          <p className="mt-1 text-sm text-ink-700">{tr("Start one and invite your friends, or open an invite link someone sent you.")}</p>
        </Card>
      ) : (
        <>
          {active.length > 0 && <TripList title={tr("Current trips")} trips={active} />}
          {done.length > 0 && <TripList title={tr("Finished")} trips={done} />}
        </>
      )}

      <Annual trips={trips}/>
      <InstallCard />
    </div>
  );
}

function TripList({ title, trips }: { title: string; trips: TripSummary[] }) {
  return (
    <section>
      <h2 className="mb-2 px-1 text-lg font-semibold">{title}</h2>
      <ul className="divide-y divide-ink-900/10 rounded-3xl bg-white shadow-sm ring-1 ring-ink-900/5">
        {trips.map((t) => (
          <li key={t.id}>
            <Link
              to={`/trips/${t.id}`}
              className="flex items-center gap-3 rounded-3xl p-4 hover:bg-ink-900/5"
            >
              <div className="grid size-12 shrink-0 place-items-center rounded-2xl bg-tangerine-100 text-xl" aria-hidden>
                <Plane size={22} className="text-tangerine-600" />
              </div>
              <div className="min-w-0 flex-1">
                <div className="font-semibold [overflow-wrap:anywhere]">{t.name}</div>
                <div className="text-sm text-ink-500">
                  {[formatDateRange(t.startDate, t.endDate), `${t.memberCount} ${t.memberCount === 1 ? 'person' : 'people'}`]
                    .filter(Boolean)
                    .join(' · ')}
                </div>
              </div>
              <div className="flex flex-col items-end gap-1">
                <Badge>{t.baseCurrency}</Badge>
                {t.myRole === 'owner' && <Badge tone="brand">{tr("Owner")}</Badge>}
              </div>
              <ChevronRight aria-hidden size={18} className="text-ink-500" />
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function JoinByLinkButton() {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState('');
  const [error, setError] = useState<string>();
  const navigate = useNavigate();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const token = extractInviteToken(value);
    if (!token) return setError('That doesn’t look like a ChickAA invite link');
    navigate(`/join/${token}`);
  };

  const paste = async () => {
    try {
      setValue(await navigator.clipboard.readText());
    } catch {
      /* permission denied: user can paste manually */
    }
  };

  if (!open) {
    return (
      <Button variant="secondary" needsNetwork onClick={() => setOpen(true)}>
        <Link2 aria-hidden size={20} /> {tr("Join a trip")}
      </Button>
    );
  }
  return (
    <div className="col-span-2">
      <Card>
        <form onSubmit={submit} className="space-y-3">
          <TextField
            label={tr("Paste the invite link")}
            placeholder="https://…/join/…"
            value={value}
            onChange={(e) => {
              setValue(e.target.value);
              setError(undefined);
            }}
            error={error}
            autoFocus
            autoCapitalize="none"
            autoCorrect="off"
            inputMode="url"
          />
          <div className="grid grid-cols-3 gap-2">
            <Button type="button" variant="ghost" onClick={() => setOpen(false)}>
              {tr("Cancel")}
            </Button>
            <Button type="button" variant="secondary" onClick={paste}>
              {tr("Paste")}
            </Button>
            <Button type="submit" disabled={!value}>
              {tr("Open")}
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
