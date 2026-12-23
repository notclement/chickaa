import { useEffect, useState } from 'react';
import { api, ApiRequestError, errorMessage } from '../api/client.ts';
import { useAuth, useMe } from '../auth/AuthContext.tsx';
import { Button, Card } from '../ui/index.tsx';
type Data = Record<string, string>;
type Snapshot = { revision: string | null; data: Data; user: string };
const config = (id: string) => 'chickaa.user.sync.' + id;
const pref = ['style', 'language'];
function storageKey(id: string, k: string) {
  if (pref.includes(k)) return 'chickaa.' + k;
  const [type, trip] = k.split('.');
  if (!/^(travel|plan|templates)\.[0-9a-f-]{36}$/.test(k)) throw Error('Unsupported setting');
  return 'chickaa.user.' + type + '.' + id + '.' + trip;
}
function local(id: string) {
  const data: Data = {};
  for (const key of Object.keys(localStorage)) {
    const parts = key.split('.');
    if (
      (parts[1] === 'user' && parts[3] === id && ['travel', 'plan', 'templates'].includes(parts[2]!)) ||
      (pref.includes(key.slice(8)) && parts[0] === 'chickaa')
    ) {
      const name = parts.length === 2 ? parts[1]! : parts[2] + '.' + parts[4];
      if (storageKey(id, name) === key) data[name] = localStorage.getItem(key)!;
    }
  }
  return data;
}
const fingerprint = (data: Data) =>
  JSON.stringify(
    Object.keys(data)
      .sort()
      .map((k) => [k, data[k]]),
  );
function remember(user: string, revision: string, data: Data) {
  localStorage.setItem(config(user), JSON.stringify({ revision, hash: fingerprint(data) }));
}
async function push(user: string, revision: string | null, data: Data) {
  const saved = await api<{ revision: string }>('/cloud', { method: 'PUT', json: { user, revision, data } });
  if (JSON.parse(localStorage.getItem('chickaa.user.last') ?? 'null')?.id === user) remember(user, saved.revision, data);
}
const announce = (message: string) => window.dispatchEvent(new CustomEvent('sync-status', { detail: message }));
let running = false;
export function SyncAgent() {
  const { user, status } = useAuth(),
    id = user?.id;
  useEffect(() => {
    if (!id || status !== 'authed' || !user?.supporter.active) return;
    let disposed = false;
    async function run(check: boolean) {
      if (disposed || running || !id || !navigator.onLine) return;
      running = true;
      try {
        const raw = localStorage.getItem(config(id));
        if (!raw) return;
        const prev = JSON.parse(raw),
          data = local(id);
        if (fingerprint(data) !== prev.hash) {
          await push(id, prev.revision, data);
          announce('Saved to cloud.');
        } else if (check) {
          const remote = await api<Snapshot>('/cloud');
          if (disposed || remote.user !== id || raw !== localStorage.getItem(config(id)) || fingerprint(local(id)) !== prev.hash)
            return;
          if (remote.revision !== prev.revision) {
            if (!remote.revision) {
              localStorage.removeItem(config(id));
              announce('Cloud copy deleted. Sync paused.');
              return;
            }
            restore(remote);
            announce('Settings synced. Reopen this screen to see updates.');
          }
        }
      } catch (e) {
        if (e instanceof ApiRequestError && [403, 409].includes(e.status)) {
          localStorage.removeItem(config(id));
          announce('Sync paused. ' + errorMessage(e));
        } else announce(errorMessage(e));
      } finally {
        running = false;
      }
    }
    const check = () => void run(true);
    check();
    const timer = setInterval(() => void run(false), 5000);
    window.addEventListener('focus', check);
    window.addEventListener('online', check);
    return () => {
      disposed = true;
      clearInterval(timer);
      window.removeEventListener('focus', check);
      window.removeEventListener('online', check);
    };
  }, [id, status, user?.supporter.active]);
  return null;
}
function restore(s: Snapshot) {
  const previous = local(s.user);
  const replace = (data: Data) => {
    for (const k of Object.keys(local(s.user))) if (!(k in data)) localStorage.removeItem(storageKey(s.user, k));
    for (const [k, v] of Object.entries(data)) localStorage.setItem(storageKey(s.user, k), v);
  };
  try {
    replace(s.data);
    remember(s.user, s.revision!, s.data);
  } catch (e) {
    replace(previous);
    throw e;
  }
  window.dispatchEvent(new Event('chick-style'));
}
export function Cloud() {
  const me = useMe(),
    [busy, setBusy] = useState(false),
    [msg, say] = useState(''),
    [on, toggle] = useState(() => {
      try {
        return !!localStorage.getItem(config(me.id));
      } catch {
        return false;
      }
    });
  useEffect(() => {
    const update = (e: Event) => {
      say((e as CustomEvent).detail);
      toggle(!!localStorage.getItem(config(me.id)));
    };
    window.addEventListener('sync-status', update);
    return () => window.removeEventListener('sync-status', update);
  }, [me.id]);
  async function act(action: 'save' | 'restore' | 'delete') {
    setBusy(true);
    try {
      const remote = await api<Snapshot>('/cloud');
      if (remote.user !== me.id || JSON.parse(localStorage.getItem('chickaa.user.last') ?? 'null')?.id !== me.id)
        throw Error('Sign in again.');
      if (action === 'save') {
        if (remote.revision && !confirm('Replace your existing cloud backup with this device’s settings?')) return;
        await push(me.id, remote.revision, local(me.id));
        toggle(true);
        say('Cloud sync enabled on this device.');
      } else {
        if (!remote.revision) throw Error('No cloud backup found.');
        if (action === 'restore') {
          if (!confirm('Replace local plans, budgets, templates and preferences with your cloud copy?')) return;
          restore(remote);
          location.reload();
        } else if (confirm('Delete the cloud copy? Local data stays on this device.')) {
          await api('/cloud', { method: 'DELETE', json: { user: me.id, revision: remote.revision } });
          localStorage.removeItem(config(me.id));
          toggle(false);
          say('Cloud backup deleted.');
        }
      }
    } catch (e) {
      say(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card>
      <details className="space-y-3 text-sm">
        <summary className="cursor-pointer font-bold text-base">Cloud sync · Supporter</summary>
        <p>
          Back up templates, budgets, cash, savings, packing, language and theme. Only your account can restore these. Device
          lock, queued expenses and local repeats stay on this device.
        </p>
        <p>
          On another device, restore first. Changes upload while the app is open. Reopen the app to receive updates. Signing out
          clears local data.
        </p>
        <fieldset disabled={busy} className="space-y-2">
          {me.supporter.active && (
            <Button needsNetwork block onClick={() => act('save')}>
              {on ? 'Back up now' : 'Enable cloud backup'}
            </Button>
          )}
          <Button variant="secondary" block needsNetwork onClick={() => act('restore')}>
            Restore from cloud
          </Button>
          {on && (
            <Button
              block
              variant="secondary"
              onClick={() => {
                localStorage.removeItem(config(me.id));
                toggle(false);
                say('Sync paused.');
              }}
            >
              Pause sync
            </Button>
          )}
          <Button block variant="ghost" needsNetwork onClick={() => act('delete')}>
            Delete cloud backup
          </Button>
        </fieldset>
        <p role="status">{msg}</p>
      </details>
    </Card>
  );
}

import { useApi } from '../api/useApi.ts';
export function Schedules({ trip }: { trip: string }) {
  const path = '/trips/' + trip + '/repeats';
  const { data, reload } = useApi(
    () => api<{ id: string; title: string; left: number; due: string; problem: string | null }[]>(path),
    [trip],
  );
  const [msg, say] = useState('');
  if (!data?.length) return null;
  const act = async (id: string, method: string) => {
    if (method === 'DELETE' && !confirm('Cancel all remaining dates for this schedule? Saved expenses will stay.')) return;
    try {
      await api(path + '/' + id, { method });
      await reload();
    } catch (e) {
      say(errorMessage(e));
    }
  };
  return (
    <Card>
      <details>
        <summary className="cursor-pointer font-bold">My cloud repeats · {data.length}</summary>
        <p className="mt-2 text-sm">
          Schedules use the original split. Due entries run hourly in Singapore time or catch up when the server wakes.
        </p>
        {data.map((r) => (
          <div key={r.id} className="border-b py-3">
            <b>{r.title}</b>
            <p>
              Next {r.due} · {r.left} left
            </p>
            {r.problem && (
              <>
                <p>Paused · {r.problem}</p>
                <Button variant="secondary" onClick={() => act(r.id, 'POST')}>
                  Retry next run
                </Button>
              </>
            )}
            <Button variant="ghost" onClick={() => act(r.id, 'DELETE')}>
              Cancel repeats
            </Button>
          </div>
        ))}
        <p role="status">{msg}</p>
      </details>
    </Card>
  );
}
