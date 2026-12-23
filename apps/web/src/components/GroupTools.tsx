import { tr } from '../lib/language.ts';
import type { Expense, TripBoard, TripDetail } from '@chickaa/contracts';
import { useState } from 'react';
import { api, post, errorMessage } from '../api/client.ts';
import { useApi } from '../api/useApi.ts';
import { useMe } from '../auth/AuthContext.tsx';
import { plainAmount } from '../lib/tripStats.ts';
import { money } from '../lib/money.ts';
import { Button, Card, TextField, SelectField, FormError } from '../ui/index.tsx';
import { useOnline } from '../offline/useOnline.ts';

type Props = { trip: TripDetail; list: Expense[]; refresh: () => void };
export function GroupTools(props: Props) {
  const [open, setOpen] = useState(false);
  const online = useOnline();
  return (
    <Card>
      <details onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary className="cursor-pointer font-bold">{tr('Group tools & activity')}</summary>
        {open && (online ? <Tools {...props} /> : <p>Connect to view group updates.</p>)}
      </details>
    </Card>
  );
}
export function Groups({ id, apply }: { id: string; apply: (ids: string[]) => void }) {
  const { data } = useApi(() => api<TripBoard>('/trips/' + id + '/board'), [id]);
  return (
    <>
      {data?.groups?.map((g) => (
        <Button key={g.id} type="button" variant="ghost" onClick={() => apply(g.members)}>
          Split equally · {g.title}
        </Button>
      ))}
    </>
  );
}
function Tools({ trip, list, refresh }: Props) {
  const me = useMe(),
    owner = trip.myRole === 'owner',
    path = '/trips/' + trip.id;
  const { data: b, setData, error } = useApi(() => api<TripBoard>(path + '/board'), [path]);
  const history = useApi(() => api<{ actor: string; title: string; date: string; action: string }[]>(path + '/activity'), [path]);
  const [editId, editPlan] = useState(''),
    [planTitle, setPlan] = useState(''),
    [day, setDay] = useState(trip.startDate ?? ''),
    [country, setCountry] = useState(''),
    [estimate, setEstimate] = useState(''),
    [link, setLink] = useState('');
  const [guest, setGuest] = useState(''),
    [title, setTitle] = useState(''),
    [members, setMembers] = useState<string[]>([]);
  const [amount, setAmount] = useState(''),
    [note, setNote] = useState(''),
    [expense, setExpense] = useState(''),
    [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false),
    [msg, setMsg] = useState('');
  const change = async (payload: object) => {
    if (busy) return;
    setBusy(true);
    setMsg('');
    try {
      setData(await post<TripBoard>(path + '/board', payload));
      editPlan('');
      setPlan('');
      setEstimate('');
      setLink('');
      setGuest('');
      setTitle('');
      setAmount('');
      setNote('');
      setReason('');
      refresh();
    } catch (e) {
      setMsg(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };
  const name = (id: string) => trip.members.find((m) => m.userId === id)?.displayName ?? 'Member';
  if (!b) return <p>{error ? errorMessage(error) : 'Loading…'}</p>;
  const partner = b.pair?.[me.id],
    paired = partner && b.pair?.[partner] === me.id;
  const active = trip.status === 'active';
  return (
    <fieldset
      disabled={busy}
      className="mt-4 space-y-4 text-sm [&_summary]:cursor-pointer [&_summary]:py-3 [&_summary]:font-semibold"
    >
      <details className="space-y-2">
        <summary>
          Shared itinerary ·{' '}
          {money(
            (b.itinerary ?? []).reduce((s, i) => s + BigInt(i.estimate), 0n),
            trip.baseCurrency,
          )}{' '}
          estimated
        </summary>
        <p>
          Estimates never change balances. Link a saved expense to show its actual cost and assign its country in annual reports.
        </p>
        {b.itinerary
          ?.slice()
          .sort((a, b) => a.date.localeCompare(b.date))
          .map((i) => {
            const e = list.find((e) => e.id === i.expense);
            return (
              <div key={i.id} className="border-t py-2">
                <b>
                  {i.date} · {i.title}
                </b>{' '}
                {i.country}
                <p>Estimate {money(i.estimate, trip.baseCurrency)}</p>
                {e && (
                  <a className="underline" href={'/expenses/' + e.id}>
                    {e.description} · {money(e.baseAmount, trip.baseCurrency)}
                  </a>
                )}
                {active && (owner || i.author === me.id) && (
                  <Button
                    variant="secondary"
                    onClick={() => {
                      editPlan(i.id);
                      setPlan(i.title);
                      setCountry(i.country);
                      setDay(i.date);
                      setEstimate(plainAmount(i.estimate, trip.baseCurrency));
                      setLink(e?.id ?? '');
                    }}
                  >
                    Edit activity
                  </Button>
                )}
                {active && (owner || i.author === me.id) && (
                  <Button variant="ghost" onClick={() => change({ op: 'unplan', id: i.id })}>
                    Remove activity
                  </Button>
                )}
              </div>
            );
          })}
        {active && (
          <>
            <TextField label="Activity" value={planTitle} maxLength={80} onChange={(e) => setPlan(e.target.value)} />
            <TextField label="Activity date" type="date" value={day} onChange={(e) => setDay(e.target.value)} />
            <TextField label="Country" value={country} maxLength={60} onChange={(e) => setCountry(e.target.value)} />
            <TextField
              label={'Estimated cost · ' + trip.baseCurrency}
              inputMode="decimal"
              value={estimate}
              onChange={(e) => setEstimate(e.target.value)}
            />
            <SelectField label="Link expense" value={link} onChange={(e) => setLink(e.target.value)}>
              <option value="">None</option>
              {list
                .filter((e) => !b.itinerary?.some((i) => i.id !== editId && i.expense === e.id))
                .map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.expenseDate} · {e.description}
                  </option>
                ))}
            </SelectField>
            <Button
              disabled={!day || !planTitle.trim()}
              onClick={() =>
                change({
                  op: 'plan',
                  id: editId || undefined,
                  date: day,
                  title: planTitle,
                  country,
                  expense: link || undefined,
                  estimate: estimate || '0',
                })
              }
            >
              {editId ? 'Save activity' : 'Add activity'}
            </Button>
          </>
        )}
      </details>
      {active && owner && (
        <details>
          <summary>{tr('Add a guest')}</summary>
          <p>Guests have no login. You manage their payments and confirmations.</p>
          <TextField label={tr('Guest name')} value={guest} maxLength={32} onChange={(e) => setGuest(e.target.value)} />
          <Button disabled={!guest.trim()} onClick={() => change({ op: 'guest', name: guest })}>
            {tr('Add guest')}
          </Button>
        </details>
      )}
      <details>
        <summary>
          {tr('Couples mode')} {paired ? '· ' + name(partner) : ''}
        </summary>
        <p>
          Both partners must select each other. The first to join handles the combined balance. Individual spending stays
          separate.
        </p>
        {Object.entries(b.pair ?? {})
          .filter(([, to]) => to === me.id)
          .map(([from]) => (
            <p key={from}>{name(from)} selected you</p>
          ))}
        <SelectField
          label={tr('My partner')}
          disabled={!active}
          value={partner ?? ''}
          onChange={(e) => change({ op: 'pair', partner: e.target.value || null })}
        >
          <option value="">{tr('Settle separately')}</option>
          {trip.members
            .filter((m) => m.userId !== me.id && !b.guests?.includes(m.userId) && !m.disabled)
            .map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.displayName}
              </option>
            ))}
        </SelectField>
      </details>
      <details>
        <summary>{tr('Saved groups · everyone')}</summary>
        {b.groups?.map((g) => (
          <p key={g.id}>
            {g.title} · {g.members.map(name).join(', ')}{' '}
            {owner && active && (
              <Button variant="ghost" onClick={() => change({ op: 'ungroup', id: g.id })}>
                {tr('Remove')}
              </Button>
            )}
          </p>
        ))}
        {active && (
          <>
            <TextField label={tr('Group name')} value={title} onChange={(e) => setTitle(e.target.value)} />
            {trip.members.map((m) => (
              <label key={m.userId} className="block py-2">
                <input
                  type="checkbox"
                  checked={members.includes(m.userId)}
                  onChange={(e) =>
                    setMembers(e.target.checked ? [...members, m.userId] : members.filter((id) => id !== m.userId))
                  }
                />{' '}
                {m.displayName}
              </label>
            ))}
            <Button disabled={!members.length || !title.trim()} onClick={() => change({ op: 'group', title, members })}>
              {tr('Save group')}
            </Button>
          </>
        )}
      </details>
      <details>
        <summary>
          {tr('Shared wallet')} ·{' '}
          {money(
            (b.wallet ?? []).reduce((s, r) => s + BigInt(r.amount), 0n),
            trip.baseCurrency,
          )}
        </summary>
        <p>Cash log only. Contributions and withdrawals do not change debts. Record shared purchases separately in expenses.</p>
        {active && (
          <>
            <TextField
              label={'Wallet amount · ' + trip.baseCurrency}
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
            />
            <TextField label={tr('Wallet note')} value={note} onChange={(e) => setNote(e.target.value)} />
            {[false, true].map((spend) => (
              <Button
                key={String(spend)}
                variant={spend ? 'secondary' : 'primary'}
                disabled={!amount || !note.trim()}
                onClick={() => change({ op: 'wallet', amount, note, spend })}
              >
                {spend ? tr('Withdraw') : tr('Contribute')}
              </Button>
            ))}
          </>
        )}
        {b.wallet
          ?.slice()
          .reverse()
          .map((w, i) => (
            <p key={i}>
              {new Date(w.date).toLocaleDateString()} · {name(w.actor)} · {w.note} ·{' '}
              {money(w.amount, trip.baseCurrency, { signed: true })}
            </p>
          ))}
      </details>
      {active && (
        <details>
          <summary>Review expenses · {b.flags?.length ?? 0} open flags</summary>
          <p>Flags pause finishing the trip until the person who raised each one or the trip owner resolves it.</p>
          {b.flags?.map((f) => (
            <p key={f.expense + f.user}>
              {name(f.user)} · {list.find((e) => e.id === f.expense)?.description ?? 'Deleted expense'} · {f.note}{' '}
              {(owner || me.id === f.user) && (
                <Button variant="ghost" onClick={() => change({ op: 'flag', expense: f.expense, author: f.user, note: '' })}>
                  {tr('Resolve')}
                </Button>
              )}
            </p>
          ))}
          <SelectField label={tr('Expense to review')} value={expense} onChange={(e) => setExpense(e.target.value)}>
            <option value="">Choose expense</option>
            {list.map((e) => (
              <option key={e.id} value={e.id}>
                {e.description} · {money(e.amount, e.currency)} · {e.expenseDate}
              </option>
            ))}
          </SelectField>
          <TextField label={tr('What needs checking?')} value={reason} onChange={(e) => setReason(e.target.value)} />
          <Button disabled={!expense || !reason.trim()} onClick={() => change({ op: 'flag', expense, note: reason })}>
            {tr('Flag expense')}
          </Button>
        </details>
      )}
      <details>
        <summary>{tr('Expense activity · latest 100 changes')}</summary>
        {history.error ? (
          <p>{errorMessage(history.error)}</p>
        ) : (
          history.data?.map((h, i) => (
            <p className="py-2" key={i}>
              {new Date(h.date).toLocaleString()} · {name(h.actor)} · {h.action} · {h.title}
            </p>
          ))
        )}
      </details>
      <FormError message={msg} />
    </fieldset>
  );
}
