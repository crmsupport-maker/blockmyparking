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
        <p className="mt-1.5 text-xs text-slate-500">{hint}</p>
      ) : null}
    </div>
  );
}

// ── Alert banner ─────────────────────────────────────────────────────────────

type AlertTone = 'info' | 'success' | 'warning' | 'error';

const ALERT_STYLE: Record<AlertTone, { wrap: string; icon: typeof Info }> = {
  info: { wrap: 'border-blue-300 bg-blue-50 text-blue-800', icon: Info },
  success: { wrap: 'border-[#A7F3D0] bg-[#ECFDF5] text-[#065F46]', icon: CheckCircle2 },
  warning: { wrap: 'border-amber-400 bg-amber-50 text-amber-800', icon: AlertTriangle },
  error: { wrap: 'border-red-300 bg-red-50 text-red-800', icon: XCircle },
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
    <div className={cn('flex items-start gap-3 rounded-md border px-4 py-3 text-sm', style.wrap, className)} role="status">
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
  return <Loader2 className={cn('h-5 w-5 animate-spin text-[#1E40AF]', className)} aria-label="Loading" />;
}

export function PageLoader({ label = 'Loading…' }: { label?: string }) {
  return (
    <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3 text-slate-500">
      <Spinner className="h-7 w-7" />
      <p className="text-sm font-medium">{label}</p>
    </div>
  );
}

export function FullscreenLoader({ label = 'Loading BMP…' }: { label?: string }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-4 bg-[#F7F8FA] text-slate-500">
      <div className="flex h-12 w-12 items-center justify-center rounded-md bg-[#0F1B2D] text-white">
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
        'animate-shimmer rounded-md bg-[linear-gradient(90deg,rgba(15,27,45,0.05)_0%,rgba(15,27,45,0.09)_50%,rgba(15,27,45,0.05)_100%)] bg-[length:400px_100%]',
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
          <Skeleton className="h-10 w-10 rounded-md" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3.5 w-2/5" />
            <Skeleton className="h-3 w-3/5" />
          </div>
          <Skeleton className="h-6 w-20 rounded-md" />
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
    <div className={cn('flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white px-6 py-12 text-center', className)}>
      <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-md bg-slate-100 text-slate-500">
        {icon ?? <Inbox className="h-5.5 w-5.5" aria-hidden />}
      </div>
      <h3 className="font-display text-base font-semibold text-slate-900">{title}</h3>
      {description ? <p className="mx-auto mt-1.5 max-w-md text-sm leading-relaxed text-slate-500">{description}</p> : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}

// ── Avatar ───────────────────────────────────────────────────────────────────

export function Avatar({ name, className, tone = 'ink' }: { name: string; className?: string; tone?: 'ink' | 'brand' | 'soft' }) {
  const tones = {
    ink: 'bg-[#0F1B2D] text-white',
    brand: 'bg-[#1E40AF] text-white',
    soft: 'bg-slate-100 text-slate-700 border border-slate-200',
  };
  return (
    <span
      className={cn(
        'inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-xs font-bold tracking-wide',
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
    neutral: 'bg-slate-100 text-slate-700',
    brand: 'bg-blue-50 text-[#1E40AF]',
    leaf: 'bg-emerald-50 text-emerald-700',
    sun: 'bg-amber-50 text-amber-700',
    sky: 'bg-blue-50 text-blue-700',
    rose: 'bg-rose-50 text-rose-700',
  };
  return (
    <div className={cn('card relative overflow-hidden p-5', className)}>
      <div className="flex items-start justify-between gap-3">
        <p className="text-xs font-medium uppercase tracking-[0.08em] text-slate-500">{label}</p>
        {icon ? <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-md [&>svg]:h-4.5 [&>svg]:w-4.5', tones[tone])}>{icon}</span> : null}
      </div>
      {loading ? (
        <Skeleton className="mt-3 h-8 w-20" />
      ) : (
        <p className="mt-2 font-mono text-2xl font-semibold leading-none tracking-tight text-[#0F1B2D] tabular-nums">{value}</p>
      )}
      {hint ? <p className="mt-2 text-xs leading-relaxed text-slate-500">{hint}</p> : null}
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
    <div
      data-tour="page-header"
      className={cn('mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-4', className)}
    >
      <div className="min-w-0">
        {eyebrow ? <p className="eyebrow mb-1.5">{eyebrow}</p> : null}
        <h1 className="font-display text-2xl font-semibold tracking-tight text-slate-900">{title}</h1>
        {description ? <p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-500">{description}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap items-center gap-2.5">{actions}</div> : null}
    </div>
  );
}

// ── Small badge ──────────────────────────────────────────────────────────────

export function Badge({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-xs font-medium leading-none text-slate-600',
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
      <div className={cn('flex items-center gap-3 text-xs font-medium text-slate-400', className)}>
        <span className="h-px flex-1 bg-slate-200" />
        {label}
        <span className="h-px flex-1 bg-slate-200" />
      </div>
    );
  }
  return <hr className={cn('border-slate-200', className)} />;
}
