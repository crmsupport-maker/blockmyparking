import { Link } from 'react-router-dom';
import { cn } from '@/lib/utils';

/** BMP product mark (the original Block My Parking logo). */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" className={cn('h-9 w-9', className)} role="img" aria-label="BMP logo">
      <rect width="40" height="40" rx="11" fill="#0B1220" />
      <rect x="8.5" y="8.5" width="10" height="10" rx="2.6" fill="#F43F5E" />
      <rect x="21.5" y="8.5" width="10" height="10" rx="2.6" fill="#FFFFFF" fillOpacity="0.92" />
      <rect x="8.5" y="21.5" width="10" height="10" rx="2.6" fill="#FFFFFF" fillOpacity="0.92" />
      <rect x="21.5" y="21.5" width="10" height="10" rx="2.6" fill="#34D399" />
    </svg>
  );
}

/** Ratna Corp. company mark (official logo, original proportions). */
export function RatnaMark({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white ring-1 ring-ink/10',
        className,
      )}
    >
      <img src="/ratna-logo.png" alt="" className="h-full w-full scale-125 object-contain" />
    </span>
  );
}

export function Brand({
  to = '/',
  light = false,
  compact = false,
  className,
}: {
  to?: string;
  light?: boolean;
  compact?: boolean;
  className?: string;
}) {
  return (
    <Link
      to={to}
      className={cn('group inline-flex items-center gap-2.5', className)}
      aria-label={compact ? 'BMP — Block My Parking' : undefined}
    >
      <LogoMark className="h-10 w-10 transition-transform duration-300 group-hover:-rotate-3" />
      {compact ? null : (
        <span className="flex flex-col leading-none">
          <span className={cn('font-display text-[19px] font-extrabold tracking-tight', light ? 'text-white' : 'text-ink')}>
            BMP
          </span>
          <span
            className={cn(
              'mt-1 text-[8.5px] font-bold uppercase tracking-[0.19em]',
              light ? 'text-white/55' : 'text-ink-400',
            )}
          >
            Block My Parking
          </span>
        </span>
      )}
    </Link>
  );
}

/** Ratna Corp. company lockup used in company-branding locations. */
export function RatnaCorpLockup({ light = false, className }: { light?: boolean; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2', className)}>
      <RatnaMark className="h-7 w-7 rounded-lg" />
      <span className="flex flex-col leading-none">
        <span className={cn('font-display text-[14px] font-extrabold tracking-tight', light ? 'text-white' : 'text-ink')}>
          Ratna Corp.
        </span>
        <span className={cn('mt-1 text-[8.5px] font-bold uppercase tracking-[0.16em]', light ? 'text-white/50' : 'text-ink-400')}>
          Residential Parking
        </span>
      </span>
    </span>
  );
}
