import {SyncAgent} from './Cloud.tsx';
import { Appearance } from './StylePicker.tsx';
import { tr, chinese, switchLanguage } from '../lib/language.ts';
import { SUPPORT_TELEGRAM } from '@chickaa/contracts';
import { useMemo } from 'react';
import { Link, Outlet, useLocation } from 'react-router';
import { useServerWaking } from '../api/serverStatus.ts';
import { useAuth } from '../auth/AuthContext.tsx';
import { OfflineBanner } from '../offline/OfflineBanner.tsx';
import { staleness, useLastUpdated } from '../offline/staleness.ts';
import { Avatar } from '../ui/index.tsx';
import { BrandLockup } from './BrandLockup.tsx';
import { PrivacyGate } from './Device.tsx';
import { Outbox } from './Outbox.tsx';
import { UpdateToast } from './UpdateToast.tsx';

export function AppShell() {
  const { user } = useAuth();
  const location = useLocation();
  const width = !user && location.pathname === '/' ? 'max-w-6xl' : 'max-w-xl';
  // New screen → forget the previous screen's "last updated" time (runs before child effects).
  useMemo(() => staleness.reset(), [location.key]); // eslint-disable-line react-hooks/exhaustive-deps
  const lastUpdated = useLastUpdated();
  return (
    <PrivacyGate key={user?.id}>
      <div className="flex min-h-dvh flex-col">
        <Appearance /><SyncAgent/>
        <header className="sticky top-0 z-20 border-b border-ink-900/5 bg-cream/90 backdrop-blur-xl [@media(prefers-reduced-transparency:reduce)]:bg-cream print:hidden">
          <div className="pt-safe px-safe pb-3">
            <div className={`mx-auto flex items-center justify-between ${width}`}>
              <Link to="/" aria-label="ChickAA home" className="rounded-xl">
                <BrandLockup size="sm" />
              </Link>
              <button
                className="ml-auto min-h-11 min-w-11 rounded-full text-sm font-semibold text-tangerine-600"
                onClick={switchLanguage}
              >
                {chinese ? 'EN' : '中文'}
              </button>
              {user && (
                <div className="flex items-center gap-2">
                  {user.isAdmin && (
                    <Link
                      to="/admin"
                      aria-label="Admin: all trips"
                      className="grid size-11 place-items-center rounded-full bg-ink-900 text-sm text-cream"
                    >
                      🛡️
                    </Link>
                  )}
                  <Link
                    to="/account"
                    aria-label={tr('Account')}
                    className="grid size-11 place-items-center rounded-full hover:bg-ink-900/5"
                  >
                    <Avatar name={user.displayName} id={user.id} size="sm" />
                  </Link>
                </div>
              )}
            </div>
          </div>
          {user?.disabled && <DisabledBanner />}
          <OfflineBanner lastUpdated={lastUpdated} />
          <WakingBanner />
          <Outbox />
        </header>
        <main className="flex-1 px-safe pb-safe">
          <div className={`mx-auto w-full pb-8 ${width}`}>
            <Outlet />
          </div>
        </main>
        <div className="print:hidden">
          <UpdateToast />
        </div>
      </div>
    </PrivacyGate>
  );
}

/** Free hosting sleeps after 15 idle minutes; say so instead of looking frozen. */
function WakingBanner() {
  const waking = useServerWaking();
  if (!waking || !navigator.onLine) return null;
  return (
    <div role="status" className="bg-sun-300 px-safe py-2 text-sm text-ink-900">
      <div className="mx-auto flex max-w-xl items-center justify-center gap-2">
        <span
          aria-hidden
          className="inline-block size-3 animate-spin rounded-full border-2 border-ink-900 border-t-transparent"
        />
        <span>
          <b>Waking up the server…</b> can take up to a minute after a quiet spell.
        </span>
      </div>
    </div>
  );
}

/** Shown on every screen while the account is disabled. */
function DisabledBanner() {
  return (
    <div role="alert" className="bg-owes px-4 py-2.5 text-center text-sm font-semibold text-white" data-testid="disabled-banner">
      Account disabled. PM{' '}
      <a
        href={`https://t.me/${SUPPORT_TELEGRAM}`}
        target="_blank"
        rel="noopener noreferrer"
        className="underline underline-offset-2"
      >
        @{SUPPORT_TELEGRAM}
      </a>{' '}
      on Telegram to figure out why. You can still view your trips.
    </div>
  );
}
