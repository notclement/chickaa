import { useState } from 'react';
import { api, errorMessage } from '../api/client.ts';
import { useApi } from '../api/useApi.ts';
import { useMe } from '../auth/AuthContext.tsx';
import { Button, Card } from '../ui/index.tsx';
import { DEVELOPER } from './MadeBy.tsx';
type Credits = { enabled: boolean; balance: number; history: { date: string; status: string }[]; pack: number };
export function useScans(id: string) {
  return useApi(() => api<{ enabled: boolean; balance: number; shared: number; allowance?: number }>('/scans/trip/' + id), [id]);
}
export function ScanCredits() {
  const me = useMe();
  const { data } = useApi(() => api<Credits>('/scans'), [me.id]);
  if (!data) return null;
  const message =
    'Hi, I’d like ' + data.pack + ' DeepSeek receipt scans for S$2 for @' + me.username + '. Please confirm payment details.';
  return (
    <Card>
      <h2 className="font-bold">DeepSeek scans · {data.balance} left</h2>
      <p className="my-2 text-sm">
        One credit per successful receipt read, even if you discard the suggestions. On-device scans are always free.
      </p>
      {data.enabled ? (
        <>
          <a
            href={'https://t.me/' + DEVELOPER.telegram + '?text=' + encodeURIComponent(message)}
            target="_blank"
            rel="noopener noreferrer"
            className="font-bold underline"
          >
            Request {data.pack} scans for S$2 on Telegram
          </a>
          <p className="text-xs mt-2">
            Available to everyone. Wait for payment instructions. Credits are added after manual verification. The S$5 QR is only
            for lifetime membership.
          </p>
        </>
      ) : (
        <p>Cloud scans are currently unavailable.</p>
      )}
      {!!data.history.length && (
        <details className="mt-3 text-sm">
          <summary>Recent credit activity</summary>
          {data.history.map((e, i) => (
            <p key={i}>
              {new Date(e.date).toLocaleString()} ·{' '}
              {e.status === 'pack'
                ? '+' + data.pack
                : e.status === 'shared'
                  ? 'Shared scan −1'
                  : e.status === 'scan'
                    ? 'Scan −1'
                    : e.status}
            </p>
          ))}
        </details>
      )}
    </Card>
  );
}
export function ShareScans({ id }: { id: string }) {
  const { data, reload } = useScans(id);
  const [message, set] = useState('');
  if (!data?.enabled || data.allowance === undefined) return null;
  return (
    <Card>
      <details>
        <summary className="font-bold">Share scans · {data.allowance} remaining</summary>
        <p className="my-2 text-sm">
          Members can spend up to this many of your {data.balance} credits. Credits are shared across trips and aren’t reserved.
          Set zero to stop sharing.
        </p>
        <form
          className="flex gap-2"
          onSubmit={async (e) => {
            e.preventDefault();
            const allowance = Number(new FormData(e.currentTarget).get('limit'));
            try {
              await api('/scans/trip/' + id, { method: 'PUT', json: { allowance } });
              await reload();
              set('Sharing limit saved.');
            } catch (err) {
              set(errorMessage(err));
            }
          }}
        >
          <input
            key={data.allowance}
            className="w-20 rounded-xl bg-cream p-2"
            type="number"
            name="limit"
            aria-label="Shared scan limit"
            min={0}
            max={Math.min(data.balance, 500)}
            defaultValue={data.allowance}
            required
          />
          <Button type="submit">Save limit</Button>
        </form>
        <p role="status">{message}</p>
      </details>
    </Card>
  );
}
