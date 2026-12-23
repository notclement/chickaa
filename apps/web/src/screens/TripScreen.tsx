import { tr } from '../lib/language.ts';
import { ChartPie, CheckCircle2, ChevronRight, FileDown, Plus, Settings, UserPlus, ArrowLeftRight } from 'lucide-react';
import { TripMedia } from '../components/TripMedia.tsx';
import { TravelTools } from '../components/TravelTools.tsx';
import {ShareScans} from '../components/DeepSeek.tsx';
import {Schedules} from '../components/Cloud.tsx';
import { Planner } from '../components/Planner.tsx';
import { GroupTools } from '../components/GroupTools.tsx';
import { BillClaims } from '../components/BillClaims.tsx';
import { useEffect } from 'react';
import { useFreshMe } from '../auth/useFreshMe.ts';
import type { BalancesResponse, ExpenseListResponse, SettlementResponse } from '@chickaa/contracts';
import { Link, useParams } from 'react-router';
import { api, ApiRequestError, errorMessage } from '../api/client.ts';
import { useApi } from '../api/useApi.ts';
import { useMe } from '../auth/AuthContext.tsx';
import { ExpenseRow } from '../components/ExpenseRow.tsx';
import { WhoOwesWho } from '../components/WhoOwesWho.tsx';
import { currencyLabel, formatDateRange } from '../lib/format.ts';
import { money, todayLocal } from '../lib/money.ts';
import { tripTag } from '@chickaa/core';
import { TripTagChip } from '../components/TripTagChip.tsx';
import { useTrip } from '../lib/useTrip.ts';
import { Avatar, Badge, ButtonLink, Card, ErrorState, Loading, ScreenTitle } from '../ui/index.tsx';

/** Trip dashboard: totals, my position, balances, recent expenses, people. */
export function TripScreen() {
  const { id } = useParams();
  const me = useMe();
  useFreshMe();
  const { trip, error, loading, reload, nameOf } = useTrip(id);
  const balances = useApi(() => api<BalancesResponse>(`/trips/${id}/balances`), [id]);
  const expenses = useApi(() => api<ExpenseListResponse>(`/trips/${id}/expenses`), [id]);
  const settle = useApi(() => api<SettlementResponse>(`/trips/${id}/settlement`), [id, trip?.status, balances.data?.totalSpent]);

  useEffect(() => {
    const refresh = () => {
      void balances.reload();
      void expenses.reload();
      void settle.reload();
    };
    window.addEventListener('expenses-synced', refresh);
    return () => window.removeEventListener('expenses-synced', refresh);
  }, [balances.reload, expenses.reload, settle.reload]);
  if (loading && !trip) return <Loading />;
  if (error) {
    const notFound = error instanceof ApiRequestError && error.status === 404;
    return (
      <ErrorState
        message={notFound ? 'This trip doesn’t exist, or you’re not a member of it.' : errorMessage(error)}
        onRetry={notFound ? undefined : reload}
      />
    );
  }
  if (!trip) return null;

  const owner = trip.myRole === 'owner';
  const viewer = trip.myRole === 'viewer'; // admin looking at someone else's trip: read-only
  const active = trip.status === 'active' && !viewer;
  const ownerName = trip.members.find((m) => m.role === 'owner')?.displayName;
  const mine = balances.data?.balances.find((b) => b.userId === me.id);
  const myNet = mine ? BigInt(mine.net) : 0n;
  const list = expenses.data?.expenses ?? [];
  // Same status tag as Admin uses (test report run 3, F10). Waits for the numbers it needs.
  const tag =
    balances.data && (trip.status === 'active' || settle.data)
      ? tripTag(
          trip,
          {
            expenseCount: balances.data.expenseCount,
            openTransfers: settle.data?.state === 'plan' ? settle.data.progress.total - settle.data.progress.confirmed : 0,
          },
          todayLocal(),
        )
      : null;

  return (
    <div className="space-y-4 pb-20">
      <ScreenTitle
        title={trip.name}
        back="/"
        subtitle={formatDateRange(trip.startDate, trip.endDate) ?? undefined}
        action={
          owner && (
            <Link
              to={`/trips/${trip.id}/edit`}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl px-2 text-sm font-semibold text-ink-700 hover:bg-ink-900/5"
            >
              <Settings size={17} aria-hidden /> {tr('Settings')}
            </Link>
          )
        }
      />

      {!viewer&&trip.sponsored&&<p className="rounded-xl bg-sun-300/20 p-3 text-sm">💛 Sponsored by {nameOf(trip.createdBy)} · Everyone can store up to five photos on expenses they can edit.</p>}
      {!viewer && expenses.data && (
        <TripMedia
          key={trip.id}
          trip={trip}
          list={list}
          refresh={() => {
            void reload();
            void expenses.reload();
            void balances.reload();
            void settle.reload();
          }}
        />
      )}
      {viewer && (
        <div className="rounded-2xl bg-ink-900 px-4 py-2 text-sm font-semibold text-cream" data-testid="admin-view">
          🛡️ Admin view · read-only (you’re not in this trip)
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone="brand">{currencyLabel(trip.baseCurrency)}</Badge>
        {tag && <TripTagChip tag={tag} />}
      </div>

      <section className="grid grid-cols-2 divide-x divide-ink-900/10 overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-ink-900/5 [overflow-wrap:anywhere]">
        <div className="p-4 sm:p-5">
          <div className="text-sm font-medium text-ink-500">{tr('Trip total')}</div>
          <div className="mt-1 text-xl font-bold tracking-tight tabular-nums sm:text-2xl" data-testid="trip-total">
            {balances.data ? money(balances.data.totalSpent, trip.baseCurrency) : '…'}
          </div>
        </div>
        {viewer ? (
          <div className="p-4 sm:p-5">
            <div className="text-sm font-medium text-ink-500">{tr('Expenses')}</div>
            <div className="mt-1 text-xl font-bold tracking-tight tabular-nums sm:text-2xl">
              {balances.data?.expenseCount ?? '…'}
            </div>
          </div>
        ) : (
          <div className={`p-4 sm:p-5 ${myNet > 0n ? 'bg-owed/10' : myNet < 0n ? 'bg-owes/10' : 'bg-white'}`}>
            <div className="text-sm font-medium text-ink-500">
              {myNet > 0n ? tr('You get back') : myNet < 0n ? tr('You owe') : tr('You’re')}
            </div>
            <div
              className={`mt-1 text-xl font-bold tracking-tight tabular-nums sm:text-2xl ${myNet > 0n ? 'text-owed' : myNet < 0n ? 'text-owes' : ''}`}
              data-testid="my-balance"
            >
              {!balances.data ? '…' : myNet === 0n ? tr('settled up') : money(myNet < 0n ? -myNet : myNet, trip.baseCurrency)}
            </div>
          </div>
        )}
      </section>

      {!viewer && expenses.data && <TravelTools key={'travel-'+trip.id} trip={trip} list={list} />}
      {owner&&active&&trip.sponsored&&<ShareScans key={trip.id} id={trip.id}/>}
      {!viewer&&<Schedules trip={trip.id}/>}
      {!viewer && <Planner key={'planner-'+trip.id} trip={trip} list={list} />}
      {!viewer && (
        <GroupTools
          trip={trip}
          list={list}
          refresh={() => {
            void reload();
            void balances.reload();
            void settle.reload();
          }}
        />
      )}
      {active && <BillClaims trip={trip} />}
      {trip.budget && balances.data && (
        <Budget budget={BigInt(trip.budget)} spent={BigInt(balances.data.totalSpent)} currency={trip.baseCurrency} />
      )}
      {trip.description && <p className="whitespace-pre-line px-1 text-ink-700">{trip.description}</p>}

      {settle.data && (trip.status === 'active' ? (balances.data?.expenseCount ?? 0) > 0 : true) && (
        <Link
          to={`/trips/${trip.id}/settle`}
          data-testid="settle-entry"
          className={`flex items-center gap-3 rounded-3xl p-4 shadow-sm ring-1 ring-ink-900/5 ${
            settle.data.progress.fullySettled ? 'bg-owed/10' : trip.status === 'active' ? 'bg-white' : 'bg-sun-300/40'
          }`}
        >
          <span className="text-2xl" aria-hidden>
            {settle.data.progress.fullySettled ? (
              <CheckCircle2 className="text-owed" />
            ) : (
              <ArrowLeftRight className="text-tangerine-600" />
            )}
          </span>
          <span className="flex-1">
            <span className="block font-bold">
              {settle.data.progress.fullySettled
                ? tr('All settled')
                : trip.status === 'active'
                  ? tr('Settle up')
                  : `Settling up · ${settle.data.progress.confirmed} of ${settle.data.progress.total} confirmed`}
            </span>
            <span className="block text-sm text-ink-700">
              {trip.status === 'active'
                ? `${settle.data.transfers.length} transfer${settle.data.transfers.length === 1 ? '' : 's'} would square everyone up`
                : settle.data.progress.fullySettled
                  ? 'Everyone has paid and been paid back'
                  : 'See who pays whom'}
            </span>
          </span>
          <span aria-hidden className="text-ink-500">
            <ChevronRight size={18} />
          </span>
        </Link>
      )}

      {settle.data && (balances.data?.expenseCount ?? 0) > 0 && (
        <WhoOwesWho tripId={trip.id} data={settle.data} me={me.id} nameOf={nameOf} />
      )}

      {(balances.data?.expenseCount ?? 0) > 0 && (
        <section className="grid grid-cols-2 gap-2" data-testid="trip-extras">
          {[
            { to: `/trips/${trip.id}/recap`, icon: ChartPie, label: tr('Trip recap') },
            { to: `/trips/${trip.id}/export`, icon: FileDown, label: tr('Export · PDF / CSV') },
          ].map((x) => (
            <Link
              key={x.to}
              to={x.to}
              className="flex items-center gap-2 rounded-3xl bg-white p-4 text-sm font-semibold shadow-sm ring-1 ring-ink-900/5"
            >
              <span aria-hidden className="text-lg">
                <x.icon size={20} className="text-tangerine-600" />
              </span>
              <span className="flex-1">{x.label}</span>
            </Link>
          ))}
        </section>
      )}

      <Card>
        <div className="flex items-center justify-between">
          <h2 className="font-bold">{tr('Recent expenses')}</h2>
          {list.length > 0 && (
            <Link to={`/trips/${trip.id}/expenses`} className="text-sm font-semibold text-tangerine-600">
              See all {list.length}
            </Link>
          )}
        </div>
        {expenses.loading && !expenses.data ? (
          <Loading />
        ) : list.length === 0 ? (
          <p className="mt-2 text-sm text-ink-500">{tr('Nothing yet. Add the first expense: hotel, dinner, taxi…')}</p>
        ) : (
          <ul className="divide-y divide-ink-900/5">
            {list.slice(0, 4).map((e) => (
              <li key={e.id}>
                <ExpenseRow e={e} me={me.id} nameOf={nameOf} />
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <h2 className="font-bold">
          {tr('People')} <span className="text-ink-500">· {trip.memberCount}</span>
        </h2>
        <ul className="my-4 flex flex-wrap gap-2">
          {trip.members.map((m) => (
            <li
              key={m.userId}
              className="flex items-center gap-2 rounded-full bg-cream py-1 pl-1 pr-3 text-sm font-semibold ring-1 ring-ink-900/5"
            >
              <Avatar name={m.displayName} id={m.userId} size="sm" />
              {m.userId === me.id ? `${m.displayName} (you)` : m.displayName}
              {m.role === 'owner' && <span className="text-xs text-tangerine-700">owner</span>}
            </li>
          ))}
        </ul>
        {owner && active ? (
          <ButtonLink to={`/trips/${trip.id}/invite`} variant="secondary" block needsNetwork>
            <UserPlus size={19} aria-hidden /> {tr('Invite people')}
          </ButtonLink>
        ) : (
          active &&
          !viewer && (
            <p className="mt-3 text-sm text-ink-500">Want to add someone? Ask {ownerName ?? 'the owner'} for an invite link.</p>
          )
        )}
      </Card>

      {active && (
        <div className="fixed inset-x-0 bottom-0 z-10 bg-cream/95 px-safe pb-safe pt-3 backdrop-blur-xl print:hidden">
          <div className="mx-auto max-w-xl">
            <ButtonLink to={`/trips/${trip.id}/expenses/new`} block needsNetwork={me.disabled}>
              <Plus size={20} aria-hidden /> {tr('Add expense')}
            </ButtonLink>
          </div>
        </div>
      )}
    </div>
  );
}

function Budget({ budget, spent, currency }: { budget: bigint; spent: bigint; currency: string }) {
  const left = budget - spent;
  const percent = (spent * 100n) / budget;
  return (
    <Card>
      <div className="flex justify-between text-sm">
        <b>{tr('Trip budget')}</b>
        <span>{money(budget, currency)}</span>
      </div>
      <progress
        className="my-2 w-full accent-tangerine-500"
        aria-label="Budget used"
        value={Number(percent > 100n ? 100n : percent)}
        max={100}
      />
      <p data-testid="budget-left" className={left < 0n ? 'font-bold text-owes' : 'font-bold'}>
        {money(left < 0n ? -left : left, currency)} {left < 0n ? 'over budget' : 'left'} · {String(percent)}% used
      </p>
    </Card>
  );
}
