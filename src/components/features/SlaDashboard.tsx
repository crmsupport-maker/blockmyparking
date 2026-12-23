import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Building2,
  CheckCircle2,
  Clock,
  Gauge,
  RefreshCw,
  Timer,
  TrendingUp,
  TriangleAlert,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Alert, ListSkeleton, PageHeader } from '@/components/ui/primitives';
import { useAuth } from '@/context/AuthContext';
import { useSlaOverview } from '@/hooks/useSla';
import { cn, formatDateTime, formatDurationCompact } from '@/lib/utils';
import type { SlaBucket } from '@/types';

/**
 * Admin SLA dashboard: aggregated queue health only (never resident
 * identities). Buckets follow the pure assessment in functions/src/sla.ts.
 */

function minutesLabel(minutes: number): string {
  if (minutes === 0) return 'immediately';
  if (minutes < 60) return `${minutes} min`;
  const hours = minutes / 60;
  return Number.isInteger(hours) ? `${hours} h` : `${hours.toFixed(1)} h`;
}

function bucketTone(bucket: 'within' | 'approaching' | 'overdue'): string {
  if (bucket === 'within') return 'border-leaf-200 bg-leaf-50 text-leaf-800';
  if (bucket === 'approaching') return 'border-sun-200 bg-sun-50 text-sun-800';
  return 'border-red-200 bg-red-50 text-red-700';
}

function BucketBar({ bucket }: { bucket: SlaBucket }) {
  const total = bucket.within + bucket.approaching + bucket.overdue;
  if (total === 0) return <span className="text-[11.5px] text-ink-300">No open requests</span>;
  const share = (value: number) => `${Math.round((value / total) * 100)}%`;
  return (
    <div className="flex h-2 w-full overflow-hidden rounded-full bg-ink/5" role="img" aria-label={`${bucket.within} within, ${bucket.approaching} approaching, ${bucket.overdue} overdue`}>
      <span className="bg-leaf-500" style={{ width: share(bucket.within) }} />
      <span className="bg-sun-500" style={{ width: share(bucket.approaching) }} />
      <span className="bg-red-500" style={{ width: share(bucket.overdue) }} />
    </div>
  );
}

export function SlaDashboard() {
  const { hasPerm } = useAuth();
  const canView = hasPerm('booking_requests.read');
  const canEdit = hasPerm('settings.update');
  const { overview, loading, error, reload } = useSlaOverview(canView);

  if (!canView) {
    return (
      <div className="space-y-6">
        <PageHeader eyebrow="Admin console" title="SLA dashboard" description="Queue health and response-target compliance." />
        <Alert tone="warning" title="You do not have access to SLA reporting">
          Your role needs the booking-requests read permission. Ask a Developer to grant it in the Permission Management Centre.
        </Alert>
      </div>
    );
  }

  const totals = overview?.totals;
  const open = totals?.open ?? 0;
  const stats = totals
    ? [
        { label: 'Open requests', value: String(open), tone: 'text-ink', hint: 'Awaiting a decision' },
        { label: 'Within target', value: String(totals.within), tone: 'text-leaf-700', hint: 'Comfortably on time' },
        { label: 'Approaching', value: String(totals.approaching), tone: 'text-sun-800', hint: '80%+ of the target used' },
        { label: 'Overdue', value: String(totals.overdue), tone: 'text-red-700', hint: 'Past the target time' },
        {
          label: 'Avg processing',
          value: totals.averageProcessingMinutes === null ? '—' : formatDurationCompact(totals.averageProcessingMinutes * 60_000),
          tone: 'text-ink',
          hint: 'Across decided requests',
        },
      ]
    : [];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Admin console"
        title="SLA dashboard"
        description="How the request queue is tracking against the published acknowledgement and decision targets. Aggregates only — no resident identities."
        actions={
          <Button variant="outline" onClick={reload} loading={loading} leftIcon={<RefreshCw className="h-4 w-4" />}>
            Refresh
          </Button>
        }
      />

      {error ? (
        <Alert tone="error" title="SLA overview could not be loaded">
          {error}
        </Alert>
      ) : null}

      {loading && !overview ? (
        <ListSkeleton rows={4} />
      ) : overview ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {stats.map((stat) => (
              <div key={stat.label} className="card px-4 py-3.5">
                <p className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-ink-300">{stat.label}</p>
                <p className={cn('mt-1 font-display text-[28px] font-extrabold leading-none tracking-tight', stat.tone)}>{stat.value}</p>
                <p className="mt-1.5 text-[11.5px] text-ink-400">{stat.hint}</p>
              </div>
            ))}
          </div>

          {overview.totals.overdue > 0 ? (
            <Alert tone="warning" title={`${overview.totals.overdue} request${overview.totals.overdue === 1 ? '' : 's'} past target`}>
              Oldest overdue requests are listed below. Open one to review, prioritise or decide it.
            </Alert>
          ) : (
            <Alert tone="success" title="No overdue requests">
              Every open request is inside its target window right now.
            </Alert>
          )}

          <div className="grid gap-5 lg:grid-cols-[1.15fr_0.85fr]">
            <section className="card overflow-hidden">
              <header className="flex items-center justify-between gap-3 border-b border-ink/8 bg-paper/35 px-5 py-4">
                <div>
                  <h2 className="flex items-center gap-2 font-display text-[17px] font-bold tracking-tight text-ink">
                    <Building2 className="h-4 w-4 text-brand-600" aria-hidden /> By project
                  </h2>
                  <p className="mt-0.5 text-[12px] text-ink-400">Open-request health for each residential project.</p>
                </div>
                <span className="inline-flex items-center gap-2 text-[10.5px] font-semibold text-ink-400">
                  <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-leaf-500" aria-hidden /> within</span>
                  <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-sun-500" aria-hidden /> approaching</span>
                  <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-red-500" aria-hidden /> overdue</span>
                </span>
              </header>
              {overview.byProject.length === 0 ? (
                <p className="px-5 py-8 text-center text-[13px] text-ink-400">No open requests right now.</p>
              ) : (
                <div className="divide-y divide-ink/6">
                  {overview.byProject.map((project) => (
                    <div key={project.projectId} className="px-5 py-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="text-[13.5px] font-semibold text-ink">{project.projectName}</p>
                        <p className="text-[12px] font-medium text-ink-400">
                          {project.open} open · {project.overdue} overdue
                        </p>
                      </div>
                      <div className="mt-2"><BucketBar bucket={project} /></div>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {(['within', 'approaching', 'overdue'] as const).map((key) => (
                          <span key={key} className={cn('inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10.5px] font-semibold leading-none', bucketTone(key))}>
                            {project[key]} {key}
                          </span>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <div className="space-y-5">
              <section className="card p-5">
                <h2 className="flex items-center gap-2 font-display text-[17px] font-bold tracking-tight text-ink">
                  <Timer className="h-4 w-4 text-brand-600" aria-hidden /> Published targets
                </h2>
                <dl className="mt-3 space-y-2 text-[12.5px]">
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-ink-400">Acknowledgement</dt>
                    <dd className="font-semibold text-ink-700">{minutesLabel(overview.policy.acknowledgementMinutes)}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-ink-400">Decision</dt>
                    <dd className="font-semibold text-ink-700">{minutesLabel(overview.policy.decisionMinutes)}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-ink-400">Clock</dt>
                    <dd className="font-semibold text-ink-700">
                      {overview.policy.businessHoursOnly
                        ? `Business hours · ${String(overview.policy.businessHours.startHour).padStart(2, '0')}:00–${String(overview.policy.businessHours.endHour).padStart(2, '0')}:00`
                        : 'Calendar time'}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-3">
                    <dt className="text-ink-400">Holidays configured</dt>
                    <dd className="font-semibold text-ink-700">{overview.policy.holidays.length}</dd>
                  </div>
                </dl>
                {canEdit ? (
                  <Link
                    to="/admin/settings?tab=sla"
                    className="mt-4 inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-brand-700 hover:underline"
                  >
                    Manage SLA targets <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                  </Link>
                ) : null}
              </section>

              <section className="card overflow-hidden">
                <header className="border-b border-ink/8 bg-paper/35 px-5 py-4">
                  <h2 className="flex items-center gap-2 font-display text-[17px] font-bold tracking-tight text-ink">
                    <TriangleAlert className="h-4 w-4 text-sun-700" aria-hidden /> Oldest overdue
                  </h2>
                  <p className="mt-0.5 text-[12px] text-ink-400">Longest-waiting requests first.</p>
                </header>
                {overview.oldestOverdue.length === 0 ? (
                  <p className="flex items-center gap-2 px-5 py-6 text-[12.5px] text-ink-400">
                    <CheckCircle2 className="h-4 w-4 text-leaf-600" aria-hidden /> Nothing overdue.
                  </p>
                ) : (
                  <ul className="divide-y divide-ink/6">
                    {overview.oldestOverdue.map((item) => (
                      <li key={item.bookingId}>
                        <Link
                          to={`/admin/bookings?booking=${item.bookingId}`}
                          className="flex items-center justify-between gap-3 px-5 py-3 transition hover:bg-paper/50"
                        >
                          <span className="min-w-0">
                            <span className="block truncate font-mono text-[12.5px] font-bold text-ink">{item.bookingRef}</span>
                            <span className="block truncate text-[11.5px] text-ink-400">
                              Parking {item.parkingNumber} · {item.projectName}
                            </span>
                          </span>
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-bold leading-none text-red-700">
                            <Clock className="h-3 w-3" aria-hidden /> {formatDurationCompact(item.overdueByMs)}
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          </div>

          <p className="flex items-center gap-2 text-[11.5px] text-ink-400">
            <Gauge className="h-3.5 w-3.5" aria-hidden />
            Calculated {formatDateTime(overview.generatedAt)} · targets are service estimates, not guarantees
            <TrendingUp className="ml-2 h-3.5 w-3.5" aria-hidden />
          </p>
        </>
      ) : null}
    </div>
  );
}
