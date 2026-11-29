import { Link } from 'react-router';

/** Shown instead of a Supporter extra for everyone else: says what it is and where to get it. */
export function SupporterLock({ what, className = '' }: { what: string; className?: string }) {
  return (
    <Link
      to="/supporter"
      className={`flex items-center gap-3 rounded-2xl bg-sun-300/30 px-4 py-3 text-sm ring-1 ring-sun-300 ${className}`}
      data-testid="supporter-lock"
    >
      <span aria-hidden className="text-lg">
        💛
      </span>
      <span className="flex-1">
        <b>{what}</b> is a Supporter extra. <span className="text-ink-700">Chip in or invite a friend to unlock it.</span>
      </span>
      <span aria-hidden className="text-ink-500">
        ›
      </span>
    </Link>
  );
}
