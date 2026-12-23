import { tr } from '../lib/language.ts';
import { useState, useEffect } from 'react';
import { api, errorMessage } from '../api/client.ts';
import type { CreateExpenseRequest } from '@chickaa/contracts';
import { todayLocal } from '../lib/money.ts';
import { useAuth } from '../auth/AuthContext.tsx';
import { useOnline } from '../offline/useOnline.ts';
import { Button } from '../ui/index.tsx';

type Pending = { trip: string; req: CreateExpenseRequest; recurring: boolean };
const prefix = (user: string) => 'chickaa.user.outbox.' + user + '.';
function entries(user: string) {
  try {
    return Object.keys(localStorage)
      .filter((k) => k.startsWith(prefix(user)))
      .map((key) => ({ key, ...(JSON.parse(localStorage.getItem(key)!) as Pending) }))
      .sort((a, b) => a.req.expenseDate.localeCompare(b.req.expenseDate));
  } catch {
    return [];
  }
}
export function queue(user: string, trip: string, req: CreateExpenseRequest, dates?: string[]) {
  const inserted: string[] = [];
  try {
    for (const expenseDate of dates ?? [req.expenseDate]) {
      const clientId = dates ? crypto.randomUUID() : req.clientId;
      const key = prefix(user) + clientId;
      localStorage.setItem(key, JSON.stringify({ trip, req: { ...req, expenseDate, clientId }, recurring: !!dates }));
      inserted.push(key);
    }
  } catch {
    inserted.forEach((k) => localStorage.removeItem(k));
    throw Error('Device storage full. Unable to queue expenses.');
  }
  window.dispatchEvent(new Event('outbox'));
}
export function Outbox() {
  const { user, status } = useAuth(),
    online = useOnline();
  const [tick, bump] = useState(0),
    [message, setMessage] = useState('');
  const id = user?.id;
  const pending = id ? entries(id) : [];
  useEffect(() => {
    const refresh = () => bump((v) => v + 1);
    const timer = setInterval(refresh, 60000);
    window.addEventListener('outbox', refresh);
    window.addEventListener('storage', refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener('outbox', refresh);
      window.removeEventListener('storage', refresh);
    };
  }, []);
  useEffect(() => {
    if (!id || status !== 'authed' || !online) return;
    let active = true;
    const sync = async () => {
      let saved = 0,
        failed = '';
      for (const { key, req, trip, recurring } of entries(id)) {
        if (!active || req.expenseDate > todayLocal() || !localStorage.getItem(key)) continue;
        try {
          await api('/trips/' + trip + '/expenses', {
            method: 'POST',
            headers: { 'X-Queued-User': id, ...(recurring ? { 'X-Recurring': '1' } : {}) },
            json: req,
          });
          if (!active) return;
          localStorage.removeItem(key);
          saved++;
        } catch (e) {
          failed = req.description + ' · ' + errorMessage(e);
          if (!navigator.onLine) break;
        }
      }
      if (active && failed) setMessage(failed);
      if (active && saved) {
        if (!failed) setMessage('Synced ' + saved + ' expense(s).');
        window.dispatchEvent(new Event('expenses-synced'));
        bump((v) => v + 1);
      }
    };
    void sync();
    return () => {
      active = false;
    };
  }, [id, status, online, tick]);
  if (!user || (!pending.length && !message)) return null;
  return (
    <div className="mx-auto max-w-xl px-4 py-2 text-sm" role="status">
      {message && <button onClick={() => setMessage('')}>{message} ×</button>}
      {!!pending.length && (
        <details>
          <summary className="cursor-pointer font-semibold">{pending.length} queued or scheduled · on this device</summary>
          <p>Syncs when ChickAA opens online. Signing out clears pending entries.</p>
          {pending.map(({ key, req }) => (
            <div key={key}>
              {req.expenseDate} · {req.description} · {req.currency} {req.amount}{' '}
              <Button
                variant="ghost"
                onClick={() => {
                  if (confirm('Remove this queued entry?')) {
                    localStorage.removeItem(key);
                    bump(tick + 1);
                  }
                }}
              >
                {tr('Remove')}
              </Button>
            </div>
          ))}
          <Button variant="secondary" onClick={() => bump(tick + 1)}>
            Retry sync
          </Button>
        </details>
      )}
    </div>
  );
}
