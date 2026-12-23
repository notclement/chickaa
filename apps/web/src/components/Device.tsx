import { tr } from '../lib/language.ts';
import { useState, useEffect, type ReactNode } from 'react';
import { api, post, del, errorMessage } from '../api/client.ts';
import { useApi } from '../api/useApi.ts';
import { useAuth, useMe } from '../auth/AuthContext.tsx';
import { Button, TextField, Card } from '../ui/index.tsx';

export function Logins({ link = false }: { link?: boolean }) {
  const { data } = useApi(() => api<{ enabled: string[]; linked: string[] }>('/identity'), []);
  const [password, setPassword] = useState(''),
    [msg, setMsg] = useState('');
  if (!data?.enabled.length) return null;
  return (
    <div className="my-3 space-y-2">
      <p>{link ? 'Linked sign-ins' : 'Use a sign-in previously linked under Account.'}</p>
      {link && (
        <TextField
          type="password"
          label="Confirm current password to link or unlink"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      )}
      {data.enabled.map((p) => (
        <Button
          key={p}
          block
          variant="secondary"
          disabled={link && !password}
          onClick={async () => {
            try {
              const { url } = await post<{ url: string }>('/identity/' + p + '/start', {
                password,
                unlink: data.linked.includes(p),
              });
              location.assign(url);
            } catch (e) {
              setMsg(errorMessage(e));
            }
          }}
        >
          {link ? (data.linked.includes(p) ? 'Unlink' : 'Link') : 'Continue with'} {p === 'apple' ? 'Apple' : 'Google'}
        </Button>
      ))}
      <p role="status">
        {msg ||
          (new URLSearchParams(location.search).has('providerError') &&
            'Could not verify the linked account. Sign in with your password and check Account.')}
      </p>
    </div>
  );
}
const lockKey = (id: string) => 'chickaa.user.lock.' + id;
const challenge = () => crypto.getRandomValues(new Uint8Array(32));
function saved(id: string) {
  try {
    return localStorage.getItem(lockKey(id));
  } catch {
    return null;
  }
}
export function PrivacyGate({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  const [unlocked, setUnlocked] = useState(''),
    [msg, setMsg] = useState('');
  const key = user && saved(user.id);
  useEffect(() => {
    const hide = () => {
      if (document.hidden) setUnlocked('');
    };
    document.addEventListener('visibilitychange', hide);
    return () => document.removeEventListener('visibilitychange', hide);
  }, []);
  if (!user || !key || unlocked === user.id) return children;
  return (
    <main className="mx-auto max-w-md space-y-4 p-6">
      <h1 className="text-2xl font-bold">ChickAA is locked</h1>
      <Button
        block
        onClick={async () => {
          try {
            const result = await navigator.credentials.get({
              publicKey: {
                challenge: challenge(),
                allowCredentials: [{ id: Uint8Array.from(atob(key), (c) => c.charCodeAt(0)), type: 'public-key' }],
                userVerification: 'required',
              },
            });
            if (result) setUnlocked(user.id);
          } catch {
            setMsg('Device verification cancelled or unavailable.');
          }
        }}
      >
        {tr('Unlock with device')}
      </Button>
      <p role="status">{msg}</p>
      <Button
        block
        variant="ghost"
        onClick={() => {
          if (confirm('Sign out and clear local data, including pending entries?')) void logout();
        }}
      >
        Sign out and reset lock
      </Button>
    </main>
  );
}
export function Device() {
  const me = useMe();
  const [msg, setMsg] = useState(''),
    [locked, setLocked] = useState(!!saved(me.id)),
    [push, setPush] = useState(false);
  const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  useEffect(() => {
    if (supported)
      void navigator.serviceWorker.ready
        .then((r) => r.pushManager.getSubscription())
        .then((s) => setPush(!!s))
        .catch(() => {});
  }, [supported]);
  async function toggleLock() {
    try {
      if (locked) {
        localStorage.removeItem(lockKey(me.id));
        setLocked(false);
        return;
      }
      const credential = (await navigator.credentials.create({
        publicKey: {
          challenge: challenge(),
          rp: { name: 'ChickAA' },
          user: { id: new TextEncoder().encode(me.id), name: me.username, displayName: me.displayName },
          pubKeyCredParams: [
            { type: 'public-key', alg: -7 },
            { type: 'public-key', alg: -257 },
          ],
          authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required' },
        },
      })) as PublicKeyCredential | null;
      if (credential) {
        localStorage.setItem(lockKey(me.id), btoa(String.fromCharCode(...new Uint8Array(credential.rawId))));
        setLocked(true);
        location.reload();
      }
    } catch {
      setMsg('Could not enable device verification. Check your device settings.');
    }
  }
  async function togglePush() {
    try {
      if (!push && (await Notification.requestPermission()) !== 'granted') {
        setMsg('Notifications are off in browser settings.');
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      if (push) {
        await del('/options/push');
        await (await reg.pushManager.getSubscription())?.unsubscribe();
        setPush(false);
      } else {
        const { key } = await api<{ key: string }>('/options/push');
        const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
        try {
          await post('/options/push', sub.toJSON());
          setPush(true);
        } catch (e) {
          await sub.unsubscribe();
          throw e;
        }
      }
      setMsg('');
    } catch (e) {
      setMsg(errorMessage(e));
    }
  }
  return (
    <Card>
      <details className="space-y-3">
        <summary className="cursor-pointer font-semibold">{tr('Device privacy & notifications')}</summary>
        <p className="text-sm">
          Hide the app when you leave it. Unlock with Face ID, a fingerprint or your device PIN. This screen lock does not encrypt
          local files or replace account sign-in.
        </p>
        {window.PublicKeyCredential ? (
          <Button variant="secondary" onClick={toggleLock}>
            {locked ? tr('Disable screen lock') : tr('Enable screen lock')}
          </Button>
        ) : (
          <p>Device verification unavailable.</p>
        )}
        <p className="text-sm">
          Optional alerts for new expenses added by other trip members. No amounts or names appear on the lock screen.
        </p>
        {supported ? (
          <Button variant="secondary" needsNetwork onClick={togglePush}>
            {push ? tr('Turn off alerts') : tr('Enable expense alerts')}
          </Button>
        ) : (
          <p>Push unavailable. On iPhone, open the installed home screen app.</p>
        )}
        <p role="status">{msg}</p>
        <Logins link />
      </details>
    </Card>
  );
}
