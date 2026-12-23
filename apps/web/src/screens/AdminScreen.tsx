import type { AdminTrip, AdminTripsResponse, AdminUser, AdminUsersResponse, SetSupporterRequest, TripTag } from '@chickaa/contracts';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { api, errorMessage } from '../api/client.ts';
import { useApi } from '../api/useApi.ts';
import { useAuth, useMe } from '../auth/AuthContext.tsx';
import { SupporterBadge, supporterUntilText } from '../components/SupporterBadge.tsx';
import { TAGS, TripTagChip } from '../components/TripTagChip.tsx';
import { formatDateRange } from '../lib/format.ts';
import { money } from '../lib/money.ts';
import { Avatar, Button, Card, ErrorState, FormError, Loading, ScreenTitle, TextField } from '../ui/index.tsx';

const ORDER: TripTag[] = ['ongoing', 'active', 'needs_finishing', 'pending_settlement', 'ended', 'deleted'];

/** Admin only: every trip and every user. Opening a trip you're not in is read-only. */
export function AdminScreen() {
  const me = useMe();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'users' ? 'users' : 'trips';
  if (!me.isAdmin) return <ErrorState message="This page doesn’t exist." />;
  return (
    <div className="space-y-4">
      <ScreenTitle
        title={tab === 'users' ? 'All users' : 'All trips'}
        subtitle="Admin view · read-only for trips you’re not in"
        back="/account"
      />
      <div className="grid grid-cols-2 gap-1 rounded-full bg-ink-900/5 p-1" role="tablist" aria-label="Admin sections">
        {(['trips', 'users'] as const).map((t) => (
          <button
            key={t}
            type="button"
            role="tab"
            aria-selected={tab === t}
            onClick={() => setParams(t === 'users' ? { tab: 'users' } : {}, { replace: true })}
            className={`min-h-10 rounded-full text-sm font-semibold ${tab === t ? 'bg-white shadow-sm' : 'text-ink-500'}`}
          >
            {t === 'trips' ? 'Trips' : 'Users'}
          </button>
        ))}
      </div>
      {tab === 'users' ? <UsersTab /> : <TripsTab />}
    </div>
  );
}

function TripsTab() {
  const { data, error, loading, reload } = useApi(() => api<AdminTripsResponse>('/admin/trips'), []);
  const [filter, setFilter] = useState<TripTag | 'all'>('all');

  if (error) return <ErrorState message={errorMessage(error)} onRetry={reload} />;
  if (loading && !data) return <Loading />;
  const trips = (data?.trips ?? []).filter((t) => filter === 'all' || t.tag === filter);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2" role="group" aria-label="Filter by status">
        <FilterChip active={filter === 'all'} onClick={() => setFilter('all')}>
          All · {data?.trips.length ?? 0}
        </FilterChip>
        {ORDER.filter((t) => data?.counts[t]).map((t) => (
          <FilterChip key={t} active={filter === t} onClick={() => setFilter(t)}>
            {TAGS[t].label} · {data!.counts[t]}
          </FilterChip>
        ))}
      </div>

      {trips.length === 0 ? (
        <Card className="text-center text-ink-500">No trips.</Card>
      ) : (
        <ul className="space-y-2">
          {trips.map((t) => (
            <li key={t.id} className="overflow-hidden rounded-3xl bg-white shadow-sm ring-1 ring-ink-900/5" data-testid="admin-trip">
              <Link to={`/trips/${t.id}`} className="block p-4 active:bg-ink-900/[0.02]">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate font-bold">{t.name}</div>
                    <div className="truncate text-sm text-ink-500">
                      by {t.ownerName} (@{t.ownerUsername}){t.iAmMember ? ' · you’re a member' : ''}
                    </div>
                  </div>
                  <TripTagChip tag={t.tag} />
                </div>
                <div className="mt-2 flex flex-wrap gap-x-3 text-xs text-ink-500">
                  <span>
                    {t.memberCount} {t.memberCount === 1 ? 'person' : 'people'}
                  </span>
                  <span>
                    {t.expenseCount} expense{t.expenseCount === 1 ? '' : 's'} · {money(t.totalSpent, t.baseCurrency)}
                  </span>
                  {formatDateRange(t.startDate, t.endDate) && <span>{formatDateRange(t.startDate, t.endDate)}</span>}
                  <span>created {new Date(t.createdAt).toLocaleDateString()}</span>
                </div>
              </Link>
              <HardDelete trip={t} onDeleted={reload} />
            </li>
          ))}
        </ul>
      )}

      <Card className="!p-4">
        <h2 className="text-sm font-bold">What the tags mean</h2>
        <ul className="mt-2 space-y-1.5 text-sm">
          {ORDER.map((t) => (
            <li key={t} className="flex items-center gap-2">
              <TripTagChip tag={t} /> <span className="text-ink-700">{TAGS[t].help}</span>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}

/** Shown when the new-trip flood guard paused someone: why, until when, and a way to lift it. */
function TripPauseControls({ user, onChanged }: { user: AdminUser; onChanged: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const lift = async () => {
    setBusy(true);
    setError(undefined);
    try {
      await api(`/admin/users/${user.id}/unblock-trips`, { method: 'POST', json: {} });
      onChanged();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mb-2 space-y-2 rounded-2xl bg-owes/5 p-3" data-testid="trip-pause">
      <div className="text-sm">
        <b>⚠️ New trips paused</b> until {new Date(user.tripsBlockedUntil!).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}
        {user.tripsBlockedReason && <span className="block text-ink-700">{user.tripsBlockedReason}</span>}
      </div>
      <Button variant="secondary" block loading={busy} onClick={() => void lift()}>
        Lift pause
      </Button>
      <FormError message={error} />
    </div>
  );
}

/** Disable (read-only) or enable an account. Disabling is refused while they have unsettled balances. */
function AccountControls({ user, onChanged }: { user: AdminUser; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const call = async (path: string, json: unknown) => {
    setBusy(true);
    setError(undefined);
    try {
      await api(path, { method: 'POST', json });
      setOpen(false);
      setNote('');
      onChanged();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (user.disabledAt) {
    return (
      <div className="mb-2 space-y-2 rounded-2xl bg-owes/5 p-3" data-testid="account-controls">
        <div className="text-sm">
          <b>🚫 Disabled</b> on {new Date(user.disabledAt).toLocaleDateString()}
          {user.disabledNote && <span className="block text-ink-700">Note: {user.disabledNote}</span>}
        </div>
        <Button variant="secondary" block loading={busy} onClick={() => void call(`/admin/users/${user.id}/enable`, {})}>
          Enable account
        </Button>
        <FormError message={error} />
      </div>
    );
  }
  if (!open) {
    return (
      <div className="mb-2 flex justify-end">
        <button type="button" onClick={() => setOpen(true)} className="min-h-9 text-sm font-semibold text-owes">
          Disable account…
        </button>
      </div>
    );
  }
  return (
    <div className="mb-2 space-y-3 rounded-2xl bg-owes/5 p-3" data-testid="account-controls">
      <p className="text-sm text-ink-700">
        <b>@{user.username}</b> will only be able to view their trips: no new trips, joining, expenses, payments or profile changes. They’ll see “Account
        disabled, PM @mashpotatas on Telegram”. Only possible once they’re settled in every trip.
      </p>
      <TextField label="Private note (optional)" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} />
      <FormError message={error} />
      <div className="grid grid-cols-2 gap-2">
        <Button variant="ghost" onClick={() => (setOpen(false), setError(undefined))}>
          Cancel
        </Button>
        <Button variant="danger" loading={busy} onClick={() => void call(`/admin/users/${user.id}/disable`, { note: note.trim() || undefined })}>
          Disable
        </Button>
      </div>
    </div>
  );
}

/** Supporter status for one user: +1 month, lifetime, or remove. */
function SupporterControls({ user, onChanged }: { user: AdminUser; onChanged: () => void }) {
  const me = useMe();
  const { sync } = useAuth();
  const [busy, setBusy] = useState<SetSupporterRequest['action'] | null>(null);
  const [error, setError] = useState<string>();
  const act = async (action: SetSupporterRequest['action']) => {
    setBusy(action);
    setError(undefined);
    try {
      await api(`/admin/users/${user.id}/supporter`, { method: 'POST', json: { action } });
      if (user.id === me.id) await sync(); // my own status: show it everywhere straight away
      onChanged();
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  };
  const s = user.supporter;
  return (
    <div className="mb-2 space-y-2 rounded-2xl bg-cream p-3" data-testid="supporter-controls">
      <div className="text-sm">
        <b>Supporter:</b>{' '}
        <span data-testid="supporter-status">{s.active ? (s.lifetime ? 'Lifetime' : `Yes, ${supporterUntilText(s)}`) : 'No'}</span>
      </div>
      <div className="text-xs text-ink-500">
        {user.referredBy ? `Invited by @${user.referredBy}` : 'Signed up without an invite'} · invited {user.invited}

      </div>
      <div className="grid grid-cols-3 gap-1.5">
        <Button variant="secondary" loading={busy === 'month'} disabled={!!busy || s.lifetime} onClick={() => void act('month')}>
          +1 month
        </Button>
        <Button variant="secondary" loading={busy === 'lifetime'} disabled={!!busy || s.lifetime} onClick={() => void act('lifetime')}>
          Lifetime
        </Button>
        <Button variant="ghost" loading={busy === 'remove'} disabled={!!busy || (!s.active && !s.until)} onClick={() => void act('remove')}>
          Remove
        </Button>
      </div>
      <Button variant="secondary" onClick={async()=>{
        const reference=prompt('Enter the verified S$2 payment transaction reference for @'+user.username);
        if(!reference||!confirm('Credit 50 scans to @'+user.username+' for this verified S$2 payment?'))return;
        try{const r=await api<{balance:number}>('/scans/grant/'+user.id,{method:'POST',json:{reference}});setError(undefined);alert('New balance · '+r.balance)}catch(err){setError(errorMessage(err))}
      }}>Credit 50 scans</Button>
      <FormError message={error} />
    </div>
  );
}

/** Lower-case letters and digits only. */
const squash = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/** "CHICKAA-" small, the code big and orange, with the searched part highlighted. */
function RefCode({ reference, needle }: { reference: string; needle: string }) {
  const code = reference.replace(/^CHICKAA-/, '');
  const at = needle ? code.toLowerCase().indexOf(needle.replace(/^chickaa/, '')) : -1;
  const len = needle.replace(/^chickaa/, '').length;
  return (
    <div className="mt-0.5 flex items-baseline gap-0.5 font-mono" data-testid="user-ref">
      <span className="text-xs font-semibold text-ink-500">CHICKAA-</span>
      <span className="text-lg font-extrabold tracking-wider text-tangerine-600">
        {at >= 0 && len > 0 ? (
          <>
            {code.slice(0, at)}
            <mark className="rounded bg-sun-300 px-0.5 text-tangerine-700">{code.slice(at, at + len)}</mark>
            {code.slice(at + len)}
          </>
        ) : (
          code
        )}
      </span>
    </div>
  );
}

/** Permanently delete a trip (e.g. test trips). Typing the exact name confirms. */
function HardDelete({ trip, onDeleted }: { trip: AdminTrip; onDeleted: () => void }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  if (!open)
    return (
      <div className="flex justify-end border-t border-ink-900/5 px-4 py-1.5">
        <button type="button" onClick={() => setOpen(true)} className="min-h-9 text-sm font-semibold text-owes">
          Delete permanently…
        </button>
      </div>
    );
  const remove = async () => {
    setBusy(true);
    setError(undefined);
    try {
      await api(`/admin/trips/${trip.id}`, { method: 'DELETE', json: { confirmName: name } });
      onDeleted();
    } catch (err) {
      setError(errorMessage(err));
      setBusy(false);
    }
  };
  return (
    <div className="space-y-3 border-t border-ink-900/5 bg-owes/5 p-4">
      <p className="text-sm text-ink-700">
        Removes the trip, its expenses and settlements <b>for everyone, forever</b>. Members’ balances in it disappear too.
      </p>
      <TextField label={`Type “${trip.name}” to confirm`} value={name} onChange={(e) => setName(e.target.value)} autoCapitalize="none" autoCorrect="off" />
      <FormError message={error} />
      <div className="grid grid-cols-2 gap-2">
        <Button variant="ghost" onClick={() => (setOpen(false), setName(''), setError(undefined))}>
          Cancel
        </Button>
        <Button variant="danger" loading={busy} disabled={name.trim() !== trip.name.trim()} onClick={remove}>
          Delete forever
        </Button>
      </div>
    </div>
  );
}

/** Every user, newest last, with the trips they own or belong to. */
function UsersTab() {
  const { data, error, loading, reload } = useApi(() => api<AdminUsersResponse>('/admin/users'), []);
  const [q, setQ] = useState('');
  const [folder, setFolder] = useState<'active' | 'flagged' | 'disabled'>('active');
  if (error) return <ErrorState message={errorMessage(error)} onRetry={reload} />;
  if (loading && !data) return <Loading />;
  const everyone = data?.users ?? [];
  const disabledCount = everyone.filter((u) => u.disabledAt).length;
  const flaggedCount = everyone.filter((u) => u.tripsBlockedUntil).length;
  const all = everyone.filter((u) => (folder === 'disabled' ? !!u.disabledAt : folder === 'flagged' ? !!u.tripsBlockedUntil : !u.disabledAt));
  // Live, anywhere-in-the-text match; spaces, dashes, dots and case are ignored, so "cde" finds
  // CHICKAA-ABCDEFGH and "chickaa-k7q" finds CHICKAA-K7QM2XPA.
  const needle = squash(q);
  const users = needle ? all.filter((u) => [u.username, u.displayName, u.reference ?? ''].some((s) => squash(s).includes(needle))) : all;

  return (
    <div className="space-y-3">
      <div className="flex gap-2" role="group" aria-label="User folders">
        <FilterChip active={folder === 'active'} onClick={() => setFolder('active')}>
          Active · {everyone.length - disabledCount}
        </FilterChip>
        <FilterChip active={folder === 'flagged'} onClick={() => setFolder('flagged')}>
          ⚠️ Flagged · {flaggedCount}
        </FilterChip>
        <FilterChip active={folder === 'disabled'} onClick={() => setFolder('disabled')}>
          🚫 Disabled · {disabledCount}
        </FilterChip>
      </div>
      <input
        type="search"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        placeholder={`Search ${all.length} user${all.length === 1 ? '' : 's'} by name, ID or ref code`}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        aria-label="Search users"
        className="min-h-11 w-full rounded-2xl bg-white px-4 ring-1 ring-ink-900/10 focus:outline-none focus:ring-2 focus:ring-ink-900"
      />
      {users.length === 0 ? (
        <Card className="text-center text-ink-500">
          {folder === 'disabled' ? 'No disabled accounts.' : folder === 'flagged' ? 'Nobody is flagged.' : 'No users.'}
        </Card>
      ) : (
        <ul className="space-y-2">
          {users.map((u) => {
            const current = u.trips.filter((t) => !t.left);
            return (
              <li key={u.id}>
                <details className="group rounded-3xl bg-white shadow-sm ring-1 ring-ink-900/5" data-testid="admin-user">
                  <summary className="flex cursor-pointer list-none items-center gap-3 p-4 [&::-webkit-details-marker]:hidden">
                    <Avatar name={u.displayName} id={u.id} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-bold">
                        {u.displayName}
                        {u.isAdmin && <span className="ml-2 rounded-full bg-ink-900 px-2 py-0.5 text-xs text-cream">Admin</span>}
                        <SupporterBadge supporter={u.supporter} className="ml-2" />
                        {u.tripsBlockedUntil && (
                          <span className="ml-2 rounded-full bg-owes/15 px-2 py-0.5 text-xs font-bold text-owes" data-testid="flag-badge">
                            ⚠️ Trips paused
                          </span>
                        )}
                      </div>
                      <div className="truncate text-sm text-ink-500">@{u.username}</div>
                      {u.reference && <RefCode reference={u.reference} needle={needle} />}
                      <div className="text-xs text-ink-500">
                        joined {new Date(u.createdAt).toLocaleDateString()}
                        {u.lastSeenAt ? ` · last active ${new Date(u.lastSeenAt).toLocaleDateString()}` : ''}
                      </div>
                    </div>
                    <span className="shrink-0 rounded-full bg-ink-900/5 px-2.5 py-1 text-xs font-semibold" data-testid="user-trip-count">
                      {current.length} trip{current.length === 1 ? '' : 's'}
                    </span>
                    <span aria-hidden className="text-ink-500 transition-transform group-open:rotate-90">›</span>
                  </summary>
                  <div className="border-t border-ink-900/5 px-4 pb-3 pt-2">
                    {u.tripsBlockedUntil && <TripPauseControls user={u} onChanged={reload} />}
                    {!u.isAdmin && <AccountControls user={u} onChanged={reload} />}
                    <SupporterControls user={u} onChanged={reload} />
                    {u.trips.length === 0 ? (
                      <p className="py-1 text-sm text-ink-500">Not in any trip yet.</p>
                    ) : (
                      <ul className="divide-y divide-ink-900/5">
                        {u.trips.map((t) => (
                          <li key={t.id}>
                            <Link to={`/trips/${t.id}`} className="flex items-center justify-between gap-2 py-2" data-testid="admin-user-trip">
                              <span className="min-w-0">
                                <span className={`block truncate font-semibold ${t.left ? 'text-ink-500 line-through' : ''}`}>{t.name}</span>
                                <span className="text-xs text-ink-500">{t.role === 'owner' ? 'Owner' : 'Member'}{t.left ? ' · left' : ''}</span>
                              </span>
                              <TripTagChip tag={t.tag} />
                            </Link>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                </details>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function FilterChip({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={`min-h-9 rounded-full px-3 text-sm font-semibold ring-1 ${active ? 'bg-ink-900 text-cream ring-ink-900' : 'bg-white ring-ink-900/10'}`}
    >
      {children}
    </button>
  );
}
