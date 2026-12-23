import { CheckCircle2, Clock, ListOrdered, RefreshCw, Timer, TrendingUp, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Alert } from '@/components/ui/primitives';
import { useQueueStatus } from '@/hooks/useSla';
import { cn, formatDateTime, formatDurationCompact } from '@/lib/utils';
import type { MyQueueStatus } from '@/types';

/**
 * Resident-facing queue position & response-target card.
 *
 * Backed by the `getMyQueueStatus` callable, which only ever returns the
 * signed-in resident's own request. Positions count comparable requests only
 * (same project, same active stage), and every due time is presented as an
 * estimate - never a promise.
 */

type QueueState = MyQueueStatus['state'];

export const SLA_STATE_META: Record<QueueState, { label: string; chip: string; dot: string }> = {
  within: { label: 'Within target', chip: 'border-leaf-200 bg-leaf-50 text-leaf-800', dot: 'bg-leaf-600' },
  approaching: { label: 'Approaching target', chip: 'border-sun-200 bg-sun-50 text-sun-800', dot: 'bg-sun-500' },
  overdue: { label: 'Overdue', chip: 'border-red-200 bg-red-50 text-red-700', dot: 'bg-red-600' },
  met: { label: 'Target met', chip: 'border-leaf-200 bg-leaf-50 text-leaf-800', dot: 'bg-leaf-600' },
  breached: { label: 'Target missed', chip: 'border-red-200 bg-red-50 text-red-700', dot: 'bg-red-600' },
  not_applicable: { label: 'Not applicable', chip: 'border-ink/10 bg-paper text-ink-500', dot: 'bg-ink-300' },
};

function stageLabel(stage: MyQueueStatus['stage']): string {
  if (stage === 'acknowledgement') return 'Awaiting acknowledgement';
  if (stage === 'decision') return 'Awaiting decision';
  return 'Closed';
}

export function QueueStatusCard({ bookingId, status, className }: { bookingId: string; status?: string; className?: string }) {
  const active = status ? ['submitted', 'pending_review'].includes(status) : true;
  const { queue, loading, error, refresh } = useQueueStatus(bookingId, true, active);

  return (
    <section className={cn('card p-5 sm:p-6', className)} aria-label="Queue position and response target">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2 font-display text-[18px] font-bold tracking-tight text-ink">
          <ListOrdered className="h-4.5 w-4.5 text-brand-600" aria-hidden /> Queue &amp; response target
        </h2>
        <Button
          size="sm"
          variant="ghost"
          onClick={refresh}
          disabled={loading}
          leftIcon={<RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} />}
        >
          Refresh
        </Button>
      </div>

      {error ? (
        <Alert tone="warning" title="Queue status unavailable" className="mt-4">
          {error}
        </Alert>
      ) : null}

      {!queue && loading ? (
        <div className="mt-4 space-y-2.5" aria-hidden>
          <div className="h-8 w-40 animate-pulse rounded-md bg-ink/5" />
          <div className="h-4 w-full animate-pulse rounded bg-ink/5" />
          <div className="h-4 w-2/3 animate-pulse rounded bg-ink/5" />
        </div>
      ) : null}

      {queue ? (
        <div className="mt-4 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-end gap-3">
              {queue.position !== null ? (
                <>
                  <p className="font-display text-[40px] font-extrabold leading-none tracking-tight text-ink">#{queue.position}</p>
                  <div className="pb-1">
                    <p className="text-[13px] font-semibold text-ink-600">
                      of {queue.comparable} comparable request{queue.comparable === 1 ? '' : 's'}
                    </p>
                    <p className="text-[12px] text-ink-400">
                      {queue.ahead === 0 ? 'You are first in the queue.' : `${queue.ahead} request${queue.ahead === 1 ? '' : 's'} ahead of you.`}
                    </p>
                  </div>
                </>
              ) : (
                <div>
                  <p className="text-[13px] font-semibold text-ink-600">No active queue position</p>
                  <p className="text-[12px] text-ink-400">Positions are shown while a request is awaiting a decision.</p>
                </div>
              )}
            </div>
            <span
              className={cn('inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11.5px] font-semibold leading-none', SLA_STATE_META[queue.state].chip)}
            >
              <span className={cn('h-1.5 w-1.5 rounded-full', SLA_STATE_META[queue.state].dot)} aria-hidden />
              {SLA_STATE_META[queue.state].label}
            </span>
          </div>

          <dl className="grid gap-x-6 gap-y-3 rounded-md border border-ink/8 bg-paper/40 px-4 py-3 text-[12.5px] sm:grid-cols-3">
            <div>
              <dt className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-ink-300">Stage</dt>
              <dd className="mt-0.5 flex items-center gap-1.5 font-semibold text-ink-700">
                <Timer className="h-3.5 w-3.5 text-ink-400" aria-hidden /> {stageLabel(queue.stage)}
              </dd>
            </div>
            <div>
              <dt className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-ink-300">Target time</dt>
              <dd className="mt-0.5 font-semibold text-ink-700">{queue.dueAt ? formatDateTime(queue.dueAt) : '—'}</dd>
            </div>
            <div>
              <dt className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-ink-300">{queue.overdueByMs > 0 ? 'Overdue by' : 'Last updated'}</dt>
              <dd className={cn('mt-0.5 font-semibold', queue.overdueByMs > 0 ? 'text-red-700' : 'text-ink-700')}>
                {queue.overdueByMs > 0 ? formatDurationCompact(queue.overdueByMs) : formatDateTime(queue.lastUpdated)}
              </dd>
            </div>
          </dl>

          {queue.estimateLabel ? (
            <p className="flex items-start gap-2 text-[12px] leading-relaxed text-ink-400">
              <TrendingUp className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              <span>
                <span className="font-semibold text-ink-600">{queue.estimateLabel}.</span> This is an estimate based on the society’s published
                response targets and current queue, not a promise of a decision time.
              </span>
            </p>
          ) : null}

          {queue.state === 'overdue' ? (
            <p className="flex items-start gap-2 rounded-md border border-sun-200 bg-sun-50 px-3.5 py-2.5 text-[12px] leading-relaxed text-sun-800">
              <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden />
              This request is past its target time. The society office has been notified by the dashboard; you can also contact them
              from your project office details.
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

/** Compact chip for request lists - only rendered for active requests. */
export function QueueStatusChip({ bookingId, className }: { bookingId: string; className?: string }) {
  const { queue, loading } = useQueueStatus(bookingId, true, true);

  if (loading && !queue) {
    return <span className={cn('inline-flex h-5 w-28 animate-pulse rounded bg-ink/5', className)} aria-hidden />;
  }
  if (!queue) return null;

  const meta = SLA_STATE_META[queue.state];
  return (
    <span className={cn('inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[10.5px] font-semibold leading-none', meta.chip, className)}>
      <Clock className="h-3 w-3" aria-hidden />
      {queue.position !== null ? `Queue #${queue.position}` : ''}
      {queue.position !== null && queue.ahead > 0 ? <span className="font-normal opacity-70">· {queue.ahead} ahead</span> : null}
      <span className="inline-flex items-center gap-1">
        <span className={cn('h-1 w-1 rounded-full', meta.dot)} aria-hidden />
        {meta.label}
      </span>
    </span>
  );
}

/** Small success note used once a request is decided. */
export function QueueDecisionNote({ state }: { state: QueueState }) {
  if (state !== 'met' && state !== 'breached') return null;
  return (
    <span className={cn('inline-flex items-center gap-1 text-[11.5px] font-semibold', state === 'met' ? 'text-leaf-700' : 'text-red-600')}>
      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
      {state === 'met' ? 'Decided within target' : 'Decided after target'}
    </span>
  );
}
