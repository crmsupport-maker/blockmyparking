import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Database,
  HardDrive,
  Mail,
  RefreshCw,
  Server,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Alert, Badge, EmptyState, PageHeader } from '@/components/ui/primitives';
import { api } from '@/lib/api';
import { formatDateTime, getErrorMessage } from '@/lib/utils';
import type { SystemHealth as SystemHealthData } from '@/types';

const COUNT_LABELS: Record<string, string> = {
  users: 'Accounts',
  activeUsers: 'Active accounts',
  disabledUsers: 'Disabled accounts',
  viewers: 'Residents',
  staff: 'Staff',
  projects: 'Projects',
  blocks: 'Blocks',
  basements: 'Basements',
  slots: 'Parking bays',
  bookings: 'Booking requests',
  pendingBookings: 'Pending requests',
  allocatedBookings: 'Allocated',
  rejectedBookings: 'Rejected',
  cancelledBookings: 'Cancelled',
  expiredBookings: 'Expired',
  documents: 'Documents',
  invitations: 'Invitations',
  imports: 'Layout imports',
};

function Status({ ok, label }: { ok: boolean; label: string }) {
  return (
    <span className={ok ? 'inline-flex items-center gap-1 font-semibold text-leaf-700' : 'inline-flex items-center gap-1 font-semibold text-sun-700'}>
      {ok ? <CheckCircle2 className="h-3.5 w-3.5" /> : <AlertTriangle className="h-3.5 w-3.5" />}
      {label}
    </span>
  );
}

export function SystemHealth() {
  const [data, setData] = useState<SystemHealthData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await api.getSystemHealth());
      setError(null);
    } catch (err) {
      setError(getErrorMessage(err, 'Could not load system health.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div>
      <PageHeader
        eyebrow="Developer console"
        title="System health"
        description="Operational snapshot: environment configuration, data volumes, email delivery and background maintenance. Secrets are never shown."
        actions={
          <Button variant="outline" size="sm" loading={loading} leftIcon={<RefreshCw className="h-3.5 w-3.5" />} onClick={() => void load()}>
            Refresh
          </Button>
        }
      />

      {error ? (
        <div className="mb-4">
          <Alert
            tone="error"
            title="Health check unavailable"
            action={
              <Button size="sm" variant="outline" onClick={() => void load()}>
                Retry
              </Button>
            }
          >
            {error}
          </Alert>
        </div>
      ) : null}

      {loading && !data ? (
        <div className="flex items-center justify-center rounded-2xl border border-ink/8 bg-white py-24 text-ink-400">
          <Activity className="mr-2 h-5 w-5 animate-pulse" /> Collecting health metrics…
        </div>
      ) : data ? (
        <div className="space-y-5">
          <section className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {[
              { icon: Server, label: 'Backend', value: data.environment.backend, extra: `Region ${data.environment.region}` },
              { icon: HardDrive, label: 'File storage', value: data.environment.storageMode, extra: data.environment.storageProvider },
              {
                icon: Mail,
                label: 'SMTP delivery',
                value: data.environment.smtpConfigured ? 'Configured' : 'Not configured',
                extra: `Notification provider: ${data.environment.emailProviderSetting ?? 'default'}`,
                ok: data.environment.smtpConfigured,
              },
              {
                icon: Sparkles,
                label: 'Gemini AI',
                value: data.environment.geminiConfigured ? data.environment.geminiModel ?? 'Configured' : 'Not configured',
                extra: 'Used for drawing recognition and bay matching',
                ok: data.environment.geminiConfigured,
              },
              {
                icon: Database,
                label: 'Cloudflare R2',
                value: data.environment.r2Configured ? 'Configured' : 'Not configured',
                extra: data.environment.storageMode === 'r2' ? 'Active storage backend' : 'Optional storage backend',
                ok: data.environment.r2Configured,
              },
            ].map((item) => (
              <div key={item.label} className="rounded-2xl border border-ink/8 bg-white p-4">
                <div className="flex items-center gap-2 text-ink-300">
                  <item.icon className="h-3.5 w-3.5" />
                  <p className="text-[10.5px] font-bold uppercase tracking-wider">{item.label}</p>
                </div>
                <p className="mt-1.5 text-[14px] font-bold capitalize text-ink">{item.value}</p>
                <p className="mt-0.5 text-[11.5px] text-ink-400">{item.extra}</p>
                {item.ok !== undefined ? (
                  <div className="mt-1.5 text-[11px]">
                    <Status ok={item.ok} label={item.ok ? 'Working configuration present' : 'Needs configuration'} />
                  </div>
                ) : null}
              </div>
            ))}
          </section>

          <section className="rounded-2xl border border-ink/8 bg-white p-4 sm:p-5">
            <h2 className="text-[14px] font-bold text-ink">Data volumes</h2>
            <p className="mt-0.5 text-[12px] text-ink-400">Aggregated counts only - no resident records are exposed here.</p>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
              {Object.entries(COUNT_LABELS).map(([key, label]) => (
                <div key={key} className="rounded-xl bg-paper/60 px-3 py-2">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-ink-300">{label}</p>
                  <p className="mt-0.5 font-display text-[20px] font-extrabold leading-none text-ink">{data.counts[key] ?? 0}</p>
                </div>
              ))}
            </div>
          </section>

          <div className="grid gap-3 lg:grid-cols-2">
            <section className="rounded-2xl border border-ink/8 bg-white p-4 sm:p-5">
              <div className="flex items-center justify-between">
                <h2 className="text-[14px] font-bold text-ink">Email delivery</h2>
                <Badge className={data.emails.failed > 0 ? 'border-red-200 bg-red-50 text-red-700' : 'border-leaf-200 bg-leaf-50 text-leaf-800'}>
                  {data.emails.failed > 0 ? `${data.emails.failed} failed` : 'Healthy'}
                </Badge>
              </div>
              <div className="mt-3 grid grid-cols-3 gap-2">
                {[
                  { label: 'Pending', value: data.emails.pending },
                  { label: 'Sending', value: data.emails.sending },
                  { label: 'Failed', value: data.emails.failed },
                ].map((entry) => (
                  <div key={entry.label} className="rounded-xl bg-paper/60 px-3 py-2">
                    <p className="text-[10px] font-bold uppercase tracking-wider text-ink-300">{entry.label}</p>
                    <p className="mt-0.5 text-[18px] font-extrabold leading-none text-ink">{entry.value}</p>
                  </div>
                ))}
              </div>
              <div className="mt-3">
                <p className="text-[11px] font-bold uppercase tracking-wider text-ink-300">Recent failures</p>
                {data.emails.recentFailures.length === 0 ? (
                  <p className="mt-1.5 flex items-center gap-1.5 text-[12px] text-leaf-700">
                    <CheckCircle2 className="h-3.5 w-3.5" /> No failed email deliveries.
                  </p>
                ) : (
                  <ul className="mt-1.5 space-y-1.5">
                    {data.emails.recentFailures.slice(0, 5).map((failure) => (
                      <li key={failure.id} className="rounded-lg border border-red-100 bg-red-50/60 px-2.5 py-1.5 text-[11.5px]">
                        <p className="flex items-center gap-1.5 font-semibold text-ink">
                          <XCircle className="h-3 w-3 shrink-0 text-red-600" /> {failure.subject}
                        </p>
                        <p className="mt-0.5 text-red-700">{failure.error}</p>
                        <p className="mt-0.5 text-ink-400">
                          {failure.attempts} attempt(s){failure.at ? ` · ${formatDateTime(failure.at)}` : ''}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>

            <div className="space-y-3">
              <section className="rounded-2xl border border-ink/8 bg-white p-4 sm:p-5">
                <h2 className="text-[14px] font-bold text-ink">Layout imports</h2>
                <p className="mt-0.5 text-[12px] text-ink-400">
                  {data.imports.total} import(s) · {data.imports.failed} failed
                </p>
                {data.imports.recentFailures.length > 0 ? (
                  <ul className="mt-2 space-y-1.5">
                    {data.imports.recentFailures.map((failure) => (
                      <li key={failure.id} className="rounded-lg border border-sun-200 bg-sun-50 px-2.5 py-1.5 text-[11.5px] text-sun-800">
                        <span className="font-semibold">{failure.fileName || failure.id}</span> · {failure.format}
                        {failure.at ? ` · ${formatDateTime(failure.at)}` : ''}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-2 text-[12px] text-leaf-700">No failed layout imports.</p>
                )}
              </section>

              <section className="rounded-2xl border border-ink/8 bg-white p-4 sm:p-5">
                <h2 className="text-[14px] font-bold text-ink">Background maintenance</h2>
                {data.maintenance.lastSweepAt ? (
                  <>
                    <p className="mt-1.5 text-[12.5px] font-semibold text-ink">{formatDateTime(data.maintenance.lastSweepAt)}</p>
                    <p className="mt-0.5 text-[12px] leading-relaxed text-ink-400">{data.maintenance.lastSweepSummary}</p>
                  </>
                ) : (
                  <EmptyState
                    className="mt-2 border-0 bg-transparent py-4"
                    title="No sweep recorded yet"
                    description="Run the expiry sweep from Settings → Maintenance, or wait for the scheduled run."
                  />
                )}
              </section>
            </div>
          </div>

          <p className="text-right text-[11px] text-ink-300">Snapshot generated {formatDateTime(data.generatedAt)}</p>
        </div>
      ) : null}
    </div>
  );
}
