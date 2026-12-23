import { tr } from '../lib/language.ts';
import { useFreshMe } from '../auth/useFreshMe.ts';
import { Username, type SupporterPayNowResponse } from '@chickaa/contracts';
import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { api, ApiRequestError, errorMessage } from '../api/client.ts';
import { useApi } from '../api/useApi.ts';
import { useMe } from '../auth/AuthContext.tsx';
import { DEVELOPER } from '../components/MadeBy.tsx';
import { SupporterBadge, supporterUntilText } from '../components/SupporterBadge.tsx';
import { isSupporter } from '../lib/supporter.ts';
import { ScanCredits } from '../components/DeepSeek.tsx';
import { SupporterPerks } from '../components/SupporterPerks.tsx';
import { TextField, Button, ButtonLink, Card, ErrorState, Loading, ScreenTitle } from '../ui/index.tsx';

const PAYNOW_PURPLE = '#7C1A78';

/** Become a Supporter: S$5 by PayNow (owner's QR + the user's reference), then a Telegram message. */
export function SupporterScreen() {
  const me = useMe();
  useFreshMe();
  const active = isSupporter(me);
  const lifetime = active && !!me.supporter?.lifetime;
  const [gift, setGift] = useState(false),
    [recipient, setRecipient] = useState('');
  const friend = Username.safeParse(recipient);
  const valid = friend.success && friend.data !== me.username;
  const { data, error, loading, reload } = useApi(
    () => (lifetime && !gift ? Promise.resolve(undefined) : api<SupporterPayNowResponse>('/supporter/paynow')),
    [lifetime, gift],
  );
  const [svg, setSvg] = useState('');
  const [png, setPng] = useState('');
  const [copied, setCopied] = useState<'ref' | 'msg' | null>(null);

  useEffect(() => {
    if (!data) return;
    const opts = {
      margin: 2,
      errorCorrectionLevel: 'M' as const,
      color: { dark: PAYNOW_PURPLE, light: '#FFFFFF' },
    };
    void QRCode.toString(data.payload, { ...opts, type: 'svg' }).then(setSvg);
    void QRCode.toDataURL(data.payload, { ...opts, width: 720 }).then(setPng);
  }, [data]);

  const notSetUp = error instanceof ApiRequestError && error.status === 404;

  const amount = data?.amount ? `S$${data.amount.replace(/\.00$/, '')}` : 'S$5';
  const message =
    data && gift
      ? `Hi, I paid ${amount} to gift lifetime ChickAA Supporter to @${recipient.trim().toLowerCase()}. Please verify the transfer and recipient before activation. My reference is ${data.reference}.`
      : data
        ? `Hi,\nJust transferred you ${amount} to show my support for ChickAA\nHere is my reference code: ${data.reference}\nThank you!`
        : '';
  const telegram = `https://t.me/${DEVELOPER.telegram}?text=${encodeURIComponent(message)}`;
  const copy = async (what: 'ref' | 'msg', text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
      window.setTimeout(() => setCopied(null), 2000);
    } catch {
      /* clipboard blocked: the text is selectable */
    }
  };

  return (
    <div className="space-y-4">
      <ScreenTitle title={active ? tr('You’re a Supporter 💛') : tr('Become a Supporter')} back="/account" />

      {active ? (
        <Card className="text-center">
          <div data-testid="supporter-thanks">
            <SupporterBadge supporter={me.supporter} />
            <h2 className="mt-3 text-lg font-extrabold">Thank you for supporting ChickAA!</h2>
            <p className="mt-1 text-sm text-ink-700">
              {lifetime ? 'You’re a Supporter for life.' : `You’re a Supporter ${supporterUntilText(me.supporter)}.`} It genuinely
              helps keep ChickAA running.
            </p>
          </div>
        </Card>
      ) : data && !error ? (
        <Card>
          <h2 className="text-2xl font-bold">{amount} for lifetime Supporter</h2>
          <p className="mt-2 text-ink-700">
            You can chip in {amount} towards development and hosting. Pay with PayNow, then send your reference on Telegram so I
            can activate your extras manually.
          </p>
        </Card>
      ) : null}

      <ScanCredits />
      <Card>
        <SupporterPerks mine={active} />
      </Card>

      <Card>
        <label className="flex items-center gap-2 font-bold">
          <input
            type="checkbox"
            checked={gift}
            onChange={(e) => {
              setGift(e.target.checked);
              setCopied(null);
            }}
          />
          Gift lifetime Supporter · S$5 per friend
        </label>
        {gift && (
          <>
            <TextField
              label="Friend’s ChickAA user ID"
              value={recipient}
              onChange={(e) => {
                setRecipient(e.target.value);
                setCopied(null);
              }}
            />
            <p className="text-sm">
              Check the exact ID with your friend before paying. Send the prepared Telegram message with your reference so we can
              verify and activate their account manually.
            </p>
            {valid ? (
              <p className="font-bold">Gift for @{recipient.trim().toLowerCase()}</p>
            ) : (
              <p>Enter a valid ID other than your own to see the payment code.</p>
            )}
          </>
        )}
      </Card>
      {(gift ? !valid : lifetime) ? null : (
        <PaySection collapsed={active && !gift}>
          {loading ? (
            <Loading />
          ) : error && !notSetUp ? (
            <ErrorState message={errorMessage(error)} onRetry={reload} />
          ) : notSetUp || !data ? (
            <Card className="text-center text-ink-700">Supporting isn’t open just yet. Check back soon!</Card>
          ) : (
            <>
              <Card>
                <h2 className="font-bold">1. Chip in {amount} by PayNow</h2>
                <div
                  className="mx-auto mt-4 w-60 overflow-hidden rounded-2xl bg-[#fff] p-2 ring-1 ring-ink-900/10 [&_svg]:h-auto [&_svg]:w-full"
                  role="img"
                  aria-label={`PayNow QR code for ${amount}`}
                  data-testid="paynow-qr"
                  // Generated locally by the qrcode library from the server's PayNow payload.
                  dangerouslySetInnerHTML={{ __html: svg }}
                />
                <div className="mt-4 rounded-2xl bg-cream px-4 py-3 text-center ring-1 ring-ink-900/10">
                  <div className="text-xs font-semibold uppercase tracking-wider text-ink-500">Your reference</div>
                  <output className="mt-0.5 block select-all font-mono text-lg font-bold" data-testid="paynow-reference">
                    {data.reference}
                  </output>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <Button variant="secondary" onClick={() => void copy('ref', data.reference)}>
                    {copied === 'ref' ? '✓ Copied' : 'Copy reference'}
                  </Button>
                  {png && (
                    <a
                      href={png}
                      download="chickaa-paynow.png"
                      className="inline-flex min-h-12 items-center justify-center rounded-2xl bg-white px-4 font-bold ring-1 ring-ink-900/10"
                    >
                      Save QR
                    </a>
                  )}
                </div>
                <p className="mt-3 text-xs text-ink-500">
                  On this phone? Save the QR (or screenshot it), then in your bank app choose <b>Scan QR → upload from photos</b>.
                  The reference is filled in for you; if your bank asks, use <b>{data.reference}</b>.
                </p>
              </Card>

              <Card>
                <h2 className="font-bold">2. Tell me on Telegram</h2>
                <p className="mt-1 text-sm text-ink-700">
                  Send your reference to <b>@{DEVELOPER.telegram}</b>. Once I verify the transfer, I’ll activate lifetime
                  Supporter for {gift ? '@' + recipient.trim().toLowerCase() : 'you'} (usually within a day).
                </p>
                <a
                  href={telegram}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-3 inline-flex min-h-12 w-full items-center justify-center rounded-2xl bg-[#076b97] px-4 py-2 text-center font-bold text-white"
                  data-testid="telegram-link"
                >
                  Message @{DEVELOPER.telegram} on Telegram
                </a>
                <button
                  type="button"
                  className="mt-2 min-h-9 w-full text-sm font-semibold text-ink-700"
                  onClick={() => void copy('msg', message)}
                >
                  {copied === 'msg' ? '✓ Message copied' : 'Copy the message instead'}
                </button>
              </Card>
            </>
          )}
        </PaySection>
      )}

      {!lifetime && (
        <ButtonLink to="/invite-friend" variant="ghost" block>
          🎁 Invite a friend and you both get a month after their first shared trip expense
        </ButtonLink>
      )}
    </div>
  );
}

/** The PayNow steps: shown in full to non-Supporters, folded away for time-limited Supporters. */
function PaySection({ collapsed, children }: { collapsed: boolean; children: React.ReactNode }) {
  if (!collapsed) return <>{children}</>;
  return (
    <details className="group rounded-3xl bg-white shadow-sm ring-1 ring-ink-900/5">
      <summary className="flex cursor-pointer list-none items-center gap-2 p-4 text-sm font-semibold [&::-webkit-details-marker]:hidden">
        <span className="flex-1">Keep it for good: chip in once for lifetime</span>
        <span aria-hidden className="text-ink-500 transition-transform group-open:rotate-90">
          ›
        </span>
      </summary>
      <div className="space-y-4 px-2 pb-3">{children}</div>
    </details>
  );
}
