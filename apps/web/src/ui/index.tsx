import {tr} from '../lib/language.ts';
import { ChevronLeft } from 'lucide-react';
import { forwardRef, useId, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from 'react';
import { useState as useStateUi } from 'react';
import { Link, useNavigate } from 'react-router';
import { useAvatarUrl } from '../lib/avatars.ts';
import { useOnline } from '../offline/useOnline.ts';
import { useAccountDisabled } from '../auth/AuthContext.tsx';

// ---------- Button ----------
type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
const VARIANTS: Record<Variant, string> = {
  primary: 'bg-tangerine-500 text-white shadow-sm hover:bg-[#ae3906] active:bg-[#963004] disabled:bg-tangerine-500/50',
  secondary: 'bg-white text-ink-900 ring-1 ring-ink-900/10 hover:bg-ink-900/5 active:bg-ink-900/5 disabled:opacity-50',
  ghost: 'text-ink-700 active:bg-ink-900/5 disabled:opacity-50',
  danger: 'bg-white text-owes ring-1 ring-owes/30 active:bg-owes/5 disabled:opacity-50',
};

export function Button({
  variant = 'primary',
  loading,
  block,
  needsNetwork,
  className = '',
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: Variant;
  loading?: boolean;
  block?: boolean;
  /** Disabled with a hint while offline (all changes need the server). */
  needsNetwork?: boolean;
}) {
  const online = useOnline();
  const accountDisabled = useAccountDisabled();
  const offline = needsNetwork && (!online || accountDisabled);
  return (
    <button
      {...rest}
      title={offline ? (accountDisabled ? 'Your account is disabled' : 'Needs a connection') : rest.title}
      disabled={rest.disabled || loading || offline}
      className={`inline-flex min-h-12 items-center justify-center gap-2 rounded-full px-4 py-2 font-semibold transition-colors ${
        block ? 'w-full' : ''
      } ${VARIANTS[variant]} ${className}`}
    >
      {loading && <Spinner />}
      {children}
    </button>
  );
}

export function ButtonLink({
  to,
  variant = 'primary',
  block,
  needsNetwork,
  children,
}: {
  to: string;
  variant?: Variant;
  block?: boolean;
  needsNetwork?: boolean;
  children: ReactNode;
}) {
  const online = useOnline();
  const accountDisabled = useAccountDisabled();
  if (needsNetwork && (!online || accountDisabled)) {
    return (
      <span
        aria-disabled="true"
        title={accountDisabled ? 'Your account is disabled' : 'Needs a connection'}
        className={`inline-flex min-h-12 items-center justify-center gap-2 rounded-full px-4 py-2 font-semibold opacity-50 ${block ? 'w-full' : ''} ${VARIANTS[variant]}`}
      >
        {children}
        <span className="text-xs font-semibold">{accountDisabled ? '· account disabled' : '· needs a connection'}</span>
      </span>
    );
  }
  return (
    <Link
      to={to}
      className={`inline-flex min-h-12 items-center justify-center gap-2 rounded-full px-4 py-2 font-semibold ${block ? 'w-full' : ''} ${VARIANTS[variant]}`}
    >
      {children}
    </Link>
  );
}

export function Spinner({ className = 'size-4' }: { className?: string }) {
  return <span aria-hidden className={`${className} inline-block animate-spin rounded-full border-2 border-current border-t-transparent`} />;
}

// ---------- Form fields ----------
interface FieldProps {
  label: string;
  hint?: ReactNode;
  error?: string | undefined;
}

export const TextField = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & FieldProps>(function TextField(
  { label, hint, error, className = '', ...rest },
  ref,
) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-sm font-semibold text-ink-700">
        {label}
      </label>
      <input
        ref={ref}
        id={id}
        aria-invalid={!!error}
        aria-describedby={error ? `${id}-err` : hint ? `${id}-hint` : undefined}
        {...rest}
        className={`block min-h-12 w-full rounded-2xl border-0 bg-white px-4 text-ink-900 ring-1 placeholder:text-ink-500 focus:ring-2 focus:ring-tangerine-500 focus:outline-none ${
          error ? 'ring-owes' : 'ring-ink-900/25'
        }`}
      />
      {error ? (
        <p id={`${id}-err`} className="mt-1.5 text-sm font-medium text-owes">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="mt-1.5 text-sm text-ink-500">
          {hint}
        </p>
      ) : null}
    </div>
  );
});

export function SelectField({ label, hint, error, className = '', children, ...rest }: SelectHTMLAttributes<HTMLSelectElement> & FieldProps) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block text-sm font-semibold text-ink-700">
        {label}
      </label>
      <select
        id={id}
        {...rest}
        className={`block min-h-12 w-full appearance-none rounded-2xl border-0 bg-white bg-[length:20px] bg-[right_1rem_center] bg-no-repeat px-4 pr-10 text-ink-900 ring-1 focus:ring-2 focus:ring-tangerine-500 focus:outline-none ${
          error ? 'ring-owes' : 'ring-ink-900/25'
        } select-chevron`}
      >
        {children}
      </select>
      {error ? <p className="mt-1.5 text-sm font-medium text-owes">{error}</p> : hint ? <p className="mt-1.5 text-sm text-ink-500">{hint}</p> : null}
    </div>
  );
}

export function FormError({ message }: { message?: string | undefined }) {
  if (!message) return null;
  return (
    <div role="alert" className="rounded-2xl bg-owes/10 px-4 py-3 text-sm font-medium text-owes">
      {message}
    </div>
  );
}

// ---------- Layout ----------
export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-3xl bg-white p-5 shadow-sm ring-1 ring-ink-900/5 ${className}`}>{children}</section>;
}

export function ScreenTitle({ title, subtitle, back, action }: { title: string; action?: ReactNode; subtitle?: ReactNode; back?: string | true }) {
  const navigate = useNavigate();
  return (
    <div className="mb-4 pt-2">
      {back && (
        <div className="flex items-center justify-between">
          <button
            onClick={() => (back === true ? navigate(-1) : navigate(back))}
            className="-ml-2 mb-1 inline-flex min-h-11 items-center gap-1 rounded-xl px-2 font-medium text-tangerine-600 active:bg-ink-900/5"
          >
            <ChevronLeft aria-hidden size={20} /> {tr("Back")}
          </button>
          {action}
        </div>
      )}
      <h1 className="text-[2rem] font-bold leading-tight tracking-tight">{title}</h1>
      {subtitle && <p className="mt-1 text-ink-700">{subtitle}</p>}
    </div>
  );
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-3 py-16 text-ink-500" role="status">
      <Spinner className="size-5" /> {label}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div className="py-12 text-center">
      <div className="text-4xl" aria-hidden>
        😵‍💫
      </div>
      <p className="mt-3 text-ink-700">{message}</p>
      {onRetry && (
        <Button variant="secondary" className="mt-4" onClick={onRetry}>
          Try again
        </Button>
      )}
    </div>
  );
}

// ---------- Avatar ----------
const AVATAR_COLORS = ['bg-[#ffd66b]', 'bg-[#ffe4d2]', 'bg-[#CDEBDF]', 'bg-[#DDE3FF]', 'bg-[#FFD9E6]', 'bg-[#E8DDFB]'];
export function Avatar({ name, id, size = 'md' }: { name: string; id: string; size?: 'sm' | 'md' | 'lg' }) {
  const url = useAvatarUrl(id);
  const [broken, setBroken] = useStateUi<string | null>(null);
  const dims = size === 'sm' ? 'size-8 text-xs' : size === 'lg' ? 'size-24 text-2xl' : 'size-11 text-sm';
  if (url && broken !== url) {
    return (
      <img
        src={url}
        alt=""
        aria-hidden
        loading="lazy"
        decoding="async"
        onError={() => setBroken(url)}
        className={`shrink-0 rounded-full bg-cream object-cover ${dims}`}
      />
    );
  }
  let h = 0;
  for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  // CJK names get one character: two wide characters don't fit the circle (test report U6).
  const first = [...name.trim()][0] ?? '';
  const initials = /[\u2E80-\u9FFF\uAC00-\uD7AF\uF900-\uFAFF]/.test(first)
    ? first
    : name
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((w) => [...w][0] ?? '')
        .join('')
        .toUpperCase();
  return (
    <span
      aria-hidden
      className={`grid shrink-0 place-items-center rounded-full font-extrabold text-[#202126] ${AVATAR_COLORS[h % AVATAR_COLORS.length]} ${dims}`}
    >
      {initials || '🐣'}
    </span>
  );
}

export function Badge({ children, tone = 'neutral' }: { children: ReactNode; tone?: 'neutral' | 'brand' | 'good' }) {
  const t = { neutral: 'bg-ink-900/5 text-ink-700', brand: 'bg-tangerine-100 text-tangerine-700', good: 'bg-owed/10 text-owed' }[tone];
  return <span className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold ${t}`}>{children}</span>;
}
