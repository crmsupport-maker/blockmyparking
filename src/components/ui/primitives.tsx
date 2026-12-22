import type { ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Inbox, Info, Loader2, XCircle } from 'lucide-react';
import { cn, initials } from '@/lib/utils';

// ── Form field wrapper ───────────────────────────────────────────────────────

export function Field({
  label,
  htmlFor,
  error,
  hint,
  required,
  children,
  className,
}: {
  label: string;
  htmlFor?: string;
  error?: string | null;
  hint?: string;
  required?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={className}>
      <label htmlFor={htmlFor} className="field-label">
        {label}
        {required ? <span className="ml-0.5 text-brand-600">*</span> : null}
      </label>
      {children}
      {error ? (
        <p className="mt-1.5 text-xs font-medium text-red-600" role="alert">
          {error}
        </p>
      ) : hint ? (
        <p className="mt-1.5 text-xs text-ink-400">{hint}</p>
      ) : null}
    </div>
  );
}

// ── Alert banner ─────────────────────────────────────────────────────────────

type AlertTone = 'info' | 'success' | 'warning' | 'error';

const ALERT_STYLE: Record<AlertTone, { wrap: string; icon: typeof Info }> = {
  info: { wrap: 'border-sky-ink-200 bg-sky-ink-50 text-sky-ink-800', icon: Info },
  success: { wrap: 'border-leaf-200 bg-leaf-50 text-leaf-800', icon: CheckCircle2 },
  warning: { wrap: 'border-sun-200 bg-sun-50 text-sun-800', icon: AlertTriangle },
  error: { wrap: 'border-red-200 bg-red-50 text-red-700', icon: XCircle },
};

export function Alert({
  tone = 'info',
  title,
  children,
  className,
  action,
}: {
  tone?: AlertTone;
  title?: string;
  children?: ReactNode;
  className?: string;
  action?: ReactNode;
}) {
  const style = ALERT_STYLE[tone];
  const Icon = style.icon;
  return (
    <div className={cn('flex items-start gap-3 rounded-xl border px-4 py-3 text-sm', style.wrap, className)} role="status">
      <Icon className="mt-0.5 h-4.5 w-4.5 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1 leading-relaxed">
        {title ? <p className="font-semibold">{title}</p> : null}
        {children ? <div className={cn(title && 'mt-0.5 opacity-90')}>{children}</div> : null}
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}

// ── Loading helpers ──────────────────────────────────────────────────────────

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cn('h-5 w-5 animate-spin text-brand-600', className)} aria-label="Loading" />;
}

export function PageLoader({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3 text-ink-400">
      <Spinner className="h-7 w-7" />
      <p className="text-sm font-medium">{label}</p>
    </div>
  );
}

export function FullscreenLoader({ label = 'Loading BMP…' }: { label?: string }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-paper text-ink-400">
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-ink text-white shadow-ink">
        <Loader2 className="h-5 w-5 animate-spin" />
      </div>
      <p className="text-sm font-medium">{label}</p>
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        'animate-shimmer rounded-lg bg-[linear-gradient(90deg,rgba(11,18,32,0.05)_0%,rgba(11,18,32,0.09)_50%,rgba(11,18,32,0.05)_100%)] bg-[length:400px_100%]',
        className,
      )}
      aria-hidden
    />
  );
}

export function ListSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-3" aria-label="Loading list">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="card flex items-center gap-4 p-4">
          <Skeleton className="h-10 w-10 rounded-xl" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3.5 w-2/5" />
            <Skeleton className="h-3 w-3/5" />
          </div>
          <Skeleton className="h-6 w-20 rounded-full" />
        </div>
      ))}
    </div>
  );
}

// ── Empty state ──────────────────────────────────────────────────────────────

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: {
  icon?: ReactNode;
  title: string;
  description?: string;
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex flex-col items-center justify-center rounded-2xl border border-dashed border-ink/15 bg-white/60 px-6 py-12 text-center', className)}>
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-paper text-ink-400">
        {icon ?? <Inbox className="h-5.5 w-5.5" aria-hidden />}
      </div>
      <h3 className="text-[15px] font-semibold text-ink">{title}</h3>
      {description ? <p className="mt-1 max-w-sm text-sm leading-relaxed text-ink-400">{description}</p> : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

// ── Avatar ───────────────────────────────────────────────────────────────────

export function Avatar({ name, className, tone = 'ink' }: { name: string; className?: string; tone?: 'ink' | 'brand' | 'soft' }) {
  const tones = {
    ink: 'bg-ink text-white',
    brand: 'bg-brand-600 text-white',
    soft: 'bg-paper text-ink border border-ink/10',
  };
  return (
    <span
      className={cn(
        'inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-xs font-bold tracking-wide',
        tones[tone],
        className,
      )}
      aria-hidden
    >
      {initials(name)}
    </span>
  );
}

// ── Stat card ────────────────────────────────────────────────────────────────

export function StatCard({
  label,
  value,
  hint,
  icon,
  tone = 'neutral',
  className,
  loading,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon?: ReactNode;
  tone?: 'neutral' | 'brand' | 'leaf' | 'sun' | 'sky' | 'rose';
  className?: string;
  loading?: boolean;
}) {
  const tones: Record<string, string> = {
    neutral: 'bg-paper text-ink',
    brand: 'bg-brand-50 text-brand-700',
    leaf: 'bg-leaf-50 text-leaf-700',
    sun: 'bg-sun-50 text-sun-700',
    sky: 'bg-sky-ink-50 text-sky-ink-700',
    rose: 'bg-rose-50 text-rose-700',
  };
  return (
    <div className={cn('card relative overflow-hidden p-5', className)}>
      <div className="flex items-start justify-between gap-3">
        <p className="text-[12.5px] font-semibold uppercase tracking-[0.08em] text-ink-400">{label}</p>
        {icon ? <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-xl [&>svg]:h-4.5 [&>svg]:w-4.5', tones[tone])}>{icon}</span> : null}
      </div>
      {loading ? (
        <Skeleton className="mt-3 h-8 w-20" />
      ) : (
        <p className="mt-2 font-display text-[28px] font-bold leading-none tracking-tight tabular-nums text-ink">{value}</p>
      )}
      {hint ? <p className="mt-2 text-xs leading-relaxed text-ink-400">{hint}</p> : null}
    </div>
  );
}

// ── Section heading ──────────────────────────────────────────────────────────

export function PageHeader({
  title,
  description,
  actions,
  eyebrow,
  className,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  eyebrow?: string;
  className?: string;
}) {
  return (
    <div data-tour="page-header" className={cn('mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between', className)}>
      <div className="min-w-0">
        {eyebrow ? <p className="eyebrow mb-1.5">{eyebrow}</p> : null}
        <h1 className="font-display text-[24px] font-bold leading-tight tracking-tight text-ink sm:text-[28px]">{title}</h1>
        {description ? <p className="mt-1.5 max-w-2xl text-[13.5px] leading-relaxed text-ink-400">{description}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div> : null}
    </div>
  );
}

// ── Small badge ──────────────────────────────────────────────────────────────

export function Badge({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border border-ink/10 bg-paper px-2.5 py-1 text-[11.5px] font-semibold leading-none text-ink-500',
        className,
      )}
    >
      {children}
    </span>
  );
}

// ── Divider ──────────────────────────────────────────────────────────────────

export function Divider({ className, label }: { className?: string; label?: string }) {
  if (label) {
    return (
      <div className={cn('flex items-center gap-3 text-xs font-medium text-ink-300', className)}>
        <span className="h-px flex-1 bg-ink/10" />
        {label}
        <span className="h-px flex-1 bg-ink/10" />
      </div>
    );
  }
  return <hr className={cn('border-ink/8', className)} />;
}
