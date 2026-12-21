import { Link } from 'react-router-dom';
import { cn } from '@/lib/utils';

/**
 * Ratna Rising Realty mark. The official logo is used unmodified (object-contain,
 * original proportions) inside a white chip so it stays legible on light and dark
 * surfaces alike.
 */
export function LogoMark({ className }: { className?: string }) {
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
      aria-label="BMP — Block My Parking, powered by Ratna Rising Realty"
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

/** Small "Powered by Ratna Rising Realty" lockup used on public surfaces. */
export function PoweredByRatna({ light = false, className }: { light?: boolean; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-2 text-[11.5px] font-semibold',
        light ? 'text-white/60' : 'text-ink-400',
        className,
      )}
    >
      <img src="/ratna-logo.png" alt="" className="h-5 w-5 rounded bg-white object-contain" />
      Powered by Ratna Rising Realty
    </span>
  );
}
