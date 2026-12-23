import {tr} from '../lib/language.ts';
import { ADMIN_USERNAME, type AuthWithRecoveryResponse, type MeResponse } from '@chickaa/contracts';
import { isReservedUsername } from '@chickaa/core';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { ApiRequestError, errorMessage, post } from '../api/client.ts';
import { useAuth } from '../auth/AuthContext.tsx';
import { RecoveryCodePanel } from '../auth/RecoveryCodePanel.tsx';
import { safeNext } from '../auth/safeNext.ts';
import {Logins} from '../components/Device.tsx';
import { MadeBy } from '../components/MadeBy.tsx';
import { displayNameProblem } from './AccountScreen.tsx';
import { clearReferral, readReferral } from '../lib/referral.ts';
import { useUnsavedChanges } from '../pwa/unsavedChanges.ts';
import { Button, Card, FormError, TextField } from '../ui/index.tsx';

function AuthFrame({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-md pt-6 sm:pt-14 sm:[&>section]:p-8">
      {children}
      <MadeBy className="mt-8" />
    </div>
  );
}

function useNextParam() {
  const [params] = useSearchParams();
  const next = safeNext(params.get('next'));
  const qs = params.get('next') ? `?next=${encodeURIComponent(next)}` : '';
  return { next, qs };
}

function fieldErrors(err: unknown): Record<string, string> {
  return err instanceof ApiRequestError ? err.fields : {};
}

export function LoginScreen() {
  const { setUser } = useAuth();
  const navigate = useNavigate();
  const { next, qs } = useNextParam();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(undefined);
    try {
      const res = await post<MeResponse>('/auth/login', { username, password });
      setUser(res.user);
      navigate(next, { replace: true });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthFrame>
      <Card>
        <h1 className="text-3xl font-bold tracking-tight">{tr("Welcome back")}</h1>
        <form onSubmit={submit} className="mt-4 space-y-4" noValidate>
          <TextField
            label={tr("User ID")}
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            required
          />
          <TextField label={tr("Password")} type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
          <FormError message={error} />
          <Button type="submit" block loading={busy} disabled={!username || !password}>
            {tr("Log in")}
          </Button>
        </form>
        <Logins/>
        <div className="mt-4 flex justify-between text-sm">
          <Link to={`/recover${qs}`} className="font-semibold text-ink-500 underline-offset-2 hover:underline">
            {tr("Forgot password?")}
          </Link>
          <Link to={`/register${qs}`} className="font-bold text-tangerine-600">
            {tr("Create account")}
          </Link>
        </div>
      </Card>
    </AuthFrame>
  );
}

export function RegisterScreen() {
  const { setUser } = useAuth();
  const navigate = useNavigate();
  const { next, qs } = useNextParam();
  const [form, setForm] = useState({
    displayName: '',
    username: '',
    password: '',
    adminSetupCode: '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [fields, setFields] = useState<Record<string, string>>({});
  const [created, setCreated] = useState<AuthWithRecoveryResponse | null>(null);
  const [referralCode] = useState(readReferral);
  useUnsavedChanges(!created && Object.values(form).some(Boolean));

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });
  const typedId = form.username.trim().toLowerCase();
  const isAdminId = typedId === ADMIN_USERNAME;
  const reservedHint = typedId.length >= 3 && !isAdminId && isReservedUsername(typedId) ? 'That ID is reserved. Please pick another' : undefined;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(undefined);
    setFields({});
    try {
      const { adminSetupCode, ...rest } = form;
      const res = await post<AuthWithRecoveryResponse>('/auth/register', {
        ...rest,
        ...(isAdminId && { adminSetupCode }),
        ...(referralCode && { referralCode }),
      });
      clearReferral();
      setCreated(res); // show the recovery code before entering the app
    } catch (err) {
      setFields(fieldErrors(err));
      setError(Object.keys(fieldErrors(err)).length ? undefined : errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (created) {
    return (
      <AuthFrame>
        <RecoveryCodePanel
          code={created.recoveryCode}
          doneLabel={tr("Let’s go")}
          onDone={() => {
            setUser(created.user);
            navigate(next, { replace: true });
          }}
        />
      </AuthFrame>
    );
  }

  return (
    <AuthFrame>
      <Card>
        <h1 className="text-3xl font-bold tracking-tight">{tr("Create your account")}</h1>
        <p className="mt-1 text-sm text-ink-700">No email or phone number needed.</p>
        {referralCode && (
          <p className="mt-3 rounded-2xl bg-sun-300/40 px-3 py-2 text-sm font-medium" data-testid="referral-banner">
            🎁 A friend invited you. You’ll both get <b>1 month as 💛 Supporter</b> once you add your first expense in a trip together.
          </p>
        )}
        <form onSubmit={submit} className="mt-4 space-y-4" noValidate>
          <TextField
            label={tr("Display name")}
            hint="What friends see on trips, e.g. “Clem”. Letters and numbers only; you can change it any time."
            autoComplete="nickname"
            value={form.displayName}
            onChange={set('displayName')}
            error={fields.displayName ?? displayNameProblem(form.displayName)}
            maxLength={40}
          />
          <TextField
            label={tr("User ID")}
            hint={
              <>
                For logging in; friends see it as @{typedId || 'yourid'}. <b>It can’t be changed later.</b> Letters, numbers, _ and .
              </>
            }
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            value={form.username}
            onChange={set('username')}
            error={fields.username ?? reservedHint}
            maxLength={24}
          />
          {isAdminId && (
            <TextField
              label="Admin setup code"
              hint="This ID is reserved for the app’s admin. Enter the one-time code to create it."
              type="password"
              autoComplete="off"
              value={form.adminSetupCode}
              onChange={set('adminSetupCode')}
            />
          )}
          <TextField
            label={tr("Password")}
            type="password"
            hint="At least 8 characters"
            autoComplete="new-password"
            value={form.password}
            onChange={set('password')}
            error={fields.password}
          />
          <FormError message={error} />
          <Button
            type="submit"
            block
            loading={busy}
            disabled={!form.displayName || !form.username || !form.password || !!reservedHint || (isAdminId && !form.adminSetupCode)}
          >
            {tr("Create account")}
          </Button>
        </form>
        <p className="mt-4 text-center text-sm text-ink-700">
          Already have one?{' '}
          <Link to={`/login${qs}`} className="font-bold text-tangerine-600">
            {tr("Log in")}
          </Link>
        </p>
      </Card>
    </AuthFrame>
  );
}

export function RecoverScreen() {
  const { setUser } = useAuth();
  const navigate = useNavigate();
  const { next, qs } = useNextParam();
  const [form, setForm] = useState({
    username: '',
    recoveryCode: '',
    newPassword: '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [fields, setFields] = useState<Record<string, string>>({});
  const [done, setDone] = useState<AuthWithRecoveryResponse | null>(null);

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) => setForm({ ...form, [k]: e.target.value });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(undefined);
    setFields({});
    try {
      setDone(await post<AuthWithRecoveryResponse>('/auth/recover', form));
    } catch (err) {
      setFields(fieldErrors(err));
      setError(Object.keys(fieldErrors(err)).length ? undefined : errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    return (
      <AuthFrame>
        <p className="mb-3 rounded-2xl bg-owed/10 px-4 py-3 text-sm font-semibold text-owed">
          ✓ Password changed. Your old recovery code no longer works. Here’s your new one:
        </p>
        <RecoveryCodePanel
          code={done.recoveryCode}
          onDone={() => {
            setUser(done.user);
            navigate(next, { replace: true });
          }}
        />
      </AuthFrame>
    );
  }

  return (
    <AuthFrame>
      <Card>
        <h1 className="text-3xl font-bold tracking-tight">{tr("Reset your password")}</h1>
        <p className="mt-1 text-sm text-ink-700">Use the recovery code you saved when you signed up.</p>
        <form onSubmit={submit} className="mt-4 space-y-4" noValidate>
          <TextField
            label={tr("User ID")}
            autoComplete="username"
            autoCapitalize="none"
            autoCorrect="off"
            value={form.username}
            onChange={set('username')}
            error={fields.username}
          />
          <TextField
            label={tr("Recovery code")}
            placeholder="XXXX-XXXX-XXXX-XXXX"
            autoCapitalize="characters"
            autoCorrect="off"
            autoComplete="one-time-code"
            spellCheck={false}
            value={form.recoveryCode}
            onChange={set('recoveryCode')}
            error={fields.recoveryCode}
            className="[&_input]:font-mono"
          />
          <TextField
            label={tr("New password")}
            type="password"
            autoComplete="new-password"
            hint="At least 8 characters"
            value={form.newPassword}
            onChange={set('newPassword')}
            error={fields.newPassword}
          />
          <FormError message={error} />
          <Button type="submit" block loading={busy} disabled={!form.username || !form.recoveryCode || !form.newPassword}>
            Reset password
          </Button>
        </form>
        <p className="mt-4 text-center text-sm">
          <Link to={`/login${qs}`} className="font-semibold text-ink-500">
            {tr("Back to log in")}
          </Link>
        </p>
      </Card>
    </AuthFrame>
  );
}
