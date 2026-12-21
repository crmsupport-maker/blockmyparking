import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Bell,
  Building2,
  CarFront,
  CheckCircle2,
  History,
  KeyRound,
  Lock,
  Mail,
  Server,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  UserCog,
  Users,
} from 'lucide-react';
import { DonutChart, type ChartDatum } from '@/components/charts/Charts';
import { Button } from '@/components/ui/Button';
import { Alert, ListSkeleton, PageHeader, StatCard } from '@/components/ui/primitives';
import { useAuth } from '@/context/AuthContext';
import { useAuditLogs, useSettings } from '@/hooks/useAdminData';
import { useStaffCatalog } from '@/hooks/useCatalog';
import { useAllUsers } from '@/hooks/useUsers';
import { ROLE_META, ROLE_ORDER } from '@/lib/constants';
import { USE_EMULATORS } from '@/lib/firebase';
import { cn, formatRelative, tsToMillis } from '@/lib/utils';

const ROLE_COLORS: Record<string, string> = {
  viewer: '#10B981',
  editor: '#0EA5E9',
  admin: '#F59E0B',
  developer: '#E11D48',
};

export function DeveloperOverview() {
  const navigate = useNavigate();
  const { profile } = useAuth();
  const { users, loading, error } = useAllUsers(true);
  const { settings, loaded: settingsLoaded } = useSettings(true);
  const { projects, blocks, basements } = useStaffCatalog(true);
  const { logs, loading: logsLoading } = useAuditLogs(true, 10);

  const stats = useMemo(() => {
    const count = (role: string) => users.filter((u) => u.role === role).length;
    const active = users.filter((u) => u.status === 'active');
    return {
      total: users.length,
      active: active.length,
      disabled: users.length - active.length,
      customers: count('viewer'),
      editors: count('editor'),
      admins: count('admin'),
      developers: count('developer'),
      activeStaff: active.filter((u) => u.role !== 'viewer').length,
    };
  }, [users]);

  const roleChart: ChartDatum[] = useMemo(
    () =>
      ROLE_ORDER.map((role) => ({
        label: ROLE_META[role].title,
        value: users.filter((u) => u.role === role).length,
        color: ROLE_COLORS[role],
      })).filter((d) => d.value > 0),
    [users],
  );

  const enabledPermissions = useMemo(() => {
    const p = settings.permissions;
    const items = [
      { label: 'Editors manage inventory', on: p.editorCanManageInventory },
      { label: 'Editors review requests', on: p.editorCanReviewBookings },
      { label: 'Editors upload documents', on: p.editorCanUploadDocuments },
      { label: 'Editors view reports', on: p.editorCanViewReports },
    ];
    return { items, on: items.filter((i) => i.on).length };
  }, [settings.permissions]);

  const emailReady = settings.notifications.emailProvider === 'console' || Boolean(settings.notifications.emailFrom);
  const nextSteps: { label: string; description: string; to: string; done: boolean }[] = [
    { label: 'Projects & blocks', description: 'Residential projects with blocks and basements', to: '/admin/projects', done: projects.length > 0 },
    { label: 'Parking inventory', description: 'Bays added or imported inside basements', to: '/admin/inventory', done: stats.total > 0 && blocks.length > 0 },
    { label: 'Staff accounts', description: 'At least one Admin or Editor to operate the desk', to: '/developer/users', done: stats.activeStaff > 0 },
    { label: 'General & letter settings', description: 'Society name, signatory and allotment letter prefix', to: '/developer/settings', done: settingsLoaded && settings.general.letterPrefix.length >= 2 },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Developer console"
        title={`System overview`}
        description={`Welcome, ${profile?.fullName ?? 'Developer'}. Full-platform visibility over accounts, roles, system settings and the audit trail, plus the complete operations console.`}
        actions={
          <>
            <Button variant="outline" leftIcon={<History className="h-4 w-4" />} onClick={() => navigate('/developer/audit-logs')}>
              Audit logs
            </Button>
            <Button variant="primary" leftIcon={<SlidersHorizontal className="h-4 w-4" />} onClick={() => navigate('/developer/settings')}>
              System settings
            </Button>
          </>
        }
      />

      {error ? (
        <Alert tone="error" title="Could not load user accounts">
          {error}
        </Alert>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="All accounts"
          value={stats.total}
          hint={`${stats.active} active · ${stats.disabled} disabled`}
          icon={<Users />}
          tone="sky"
          loading={loading}
        />
        <StatCard
          label="Staff accounts"
          value={stats.editors + stats.admins + stats.developers}
          hint={`${stats.editors} editor · ${stats.admins} admin · ${stats.developers} developer`}
          icon={<ShieldCheck />}
          tone="brand"
          loading={loading}
        />
        <StatCard
          label="Resident accounts"
          value={stats.customers}
          hint="Customers with the Viewer role"
          icon={<UserCog />}
          tone="leaf"
          loading={loading}
        />
        <StatCard
          label="Editor permissions enabled"
          value={`${enabledPermissions.on} / 4`}
          hint="Changed under System settings → Editor permissions"
          icon={<SlidersHorizontal />}
          tone="sun"
          loading={!settingsLoaded}
        />
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <section className="card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink/8 bg-paper/35 px-5 py-4">
            <div>
              <h2 className="font-display text-[17px] font-bold tracking-tight text-ink">Role distribution</h2>
              <p className="mt-0.5 text-[12.5px] text-ink-400">Every account is assigned exactly one role. Roles are stored on the profile and enforced through custom claims.</p>
            </div>
            <Button variant="outline" size="sm" rightIcon={<ArrowRight className="h-3.5 w-3.5" />} onClick={() => navigate('/developer/users')}>
              Users &amp; roles
            </Button>
          </div>
          <div className="grid gap-5 p-5 sm:grid-cols-[220px_minmax(0,1fr)]">
            {loading && users.length === 0 ? (
              <ListSkeleton rows={3} />
            ) : (
              <>
                <DonutChart data={roleChart} height={190} centerValue={stats.total} centerLabel="Accounts" emptyLabel="No accounts yet" legendClassName="hidden" />
                <ul className="space-y-2.5">
                  {ROLE_ORDER.map((role) => {
                    const meta = ROLE_META[role];
                    const count = users.filter((u) => u.role === role).length;
                    const active = users.filter((u) => u.role === role && u.status === 'active').length;
                    return (
                      <li key={role} className="flex items-start gap-3 rounded-2xl border border-ink/8 bg-white p-3">
                        <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: ROLE_COLORS[role] }} aria-hidden />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-[13px] font-bold text-ink">{meta.label}</p>
                            <p className="font-mono text-[13px] font-bold text-ink">{count}</p>
                          </div>
                          <p className="mt-0.5 line-clamp-2 text-[11.5px] leading-snug text-ink-400">{meta.blurb}</p>
                          <p className="mt-1 text-[11px] font-semibold text-ink-300">
                            {active} active · {count - active} disabled
                          </p>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </div>
        </section>

        <div className="space-y-5">
          <section className="card overflow-hidden">
            <div className="flex items-center justify-between gap-3 border-b border-ink/8 bg-paper/35 px-5 py-4">
              <div>
                <h2 className="font-display text-[17px] font-bold tracking-tight text-ink">System configuration</h2>
                <p className="mt-0.5 text-[12.5px] text-ink-400">Live view of the settings that shape the platform.</p>
              </div>
              <Button variant="ghost" size="sm" rightIcon={<ArrowRight className="h-3.5 w-3.5" />} onClick={() => navigate('/developer/settings')}>
                Edit
              </Button>
            </div>
            <dl className="divide-y divide-ink/6 text-[12.5px]">
              <div className="flex items-center justify-between gap-3 px-5 py-3">
                <dt className="flex items-center gap-2 text-ink-400">
                  <Server className="h-4 w-4" aria-hidden /> Runtime
                </dt>
                <dd>
                  <span
                    className={cn(
                      'rounded-full border px-2 py-0.5 text-[11px] font-semibold',
                      USE_EMULATORS ? 'border-sun-200 bg-sun-50 text-sun-800' : 'border-leaf-200 bg-leaf-50 text-leaf-800',
                    )}
                  >
                    {USE_EMULATORS ? 'Local emulators' : 'Production Firebase'}
                  </span>
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 px-5 py-3">
                <dt className="flex items-center gap-2 text-ink-400">
                  <Building2 className="h-4 w-4" aria-hidden /> Catalog
                </dt>
                <dd className="font-semibold text-ink">
                  {projects.length} projects · {blocks.length} blocks · {basements.length} basements
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 px-5 py-3">
                <dt className="flex items-center gap-2 text-ink-400">
                  <Lock className="h-4 w-4" aria-hidden /> Hold time
                </dt>
                <dd className="font-semibold text-ink">
                  {settings.booking.lockDurationMinutes} min · expiry {settings.booking.pendingExpiryHours}h · max {settings.booking.maxActiveRequestsPerUser} active
                </dd>
              </div>
              <div className="flex items-start justify-between gap-3 px-5 py-3">
                <dt className="flex items-center gap-2 text-ink-400">
                  <Mail className="h-4 w-4" aria-hidden /> Email provider
                </dt>
                <dd className="text-right">
                  <span className="block font-semibold capitalize text-ink">{settings.notifications.emailProvider}</span>
                  <span className="block text-[11px] text-ink-400">{emailReady ? settings.notifications.emailFrom : 'Sender not configured'}</span>
                </dd>
              </div>
              <div className="flex items-center justify-between gap-3 px-5 py-3">
                <dt className="flex items-center gap-2 text-ink-400">
                  <Bell className="h-4 w-4" aria-hidden /> Customer cancellation
                </dt>
                <dd>
                  <span
                    className={cn(
                      'rounded-full border px-2 py-0.5 text-[11px] font-semibold',
                      settings.booking.allowCustomerCancelPending ? 'border-leaf-200 bg-leaf-50 text-leaf-800' : 'border-ink/10 bg-paper text-ink-500',
                    )}
                  >
                    {settings.booking.allowCustomerCancelPending ? 'Allowed' : 'Disabled'}
                  </span>
                </dd>
              </div>
            </dl>
          </section>

          <section className="card overflow-hidden">
            <div className="border-b border-ink/8 bg-paper/35 px-5 py-4">
              <h2 className="font-display text-[17px] font-bold tracking-tight text-ink">Setup checklist</h2>
              <p className="mt-0.5 text-[12.5px] text-ink-400">The essentials for a working parking operation.</p>
            </div>
            <ul className="divide-y divide-ink/6">
              {nextSteps.map((step) => (
                <li key={step.label}>
                  <button
                    type="button"
                    onClick={() => navigate(step.to)}
                    className="flex w-full items-center gap-3 px-5 py-3 text-left transition hover:bg-paper/30"
                  >
                    <span
                      className={cn(
                        'flex h-7 w-7 shrink-0 items-center justify-center rounded-lg',
                        step.done ? 'bg-leaf-50 text-leaf-700' : 'bg-sun-50 text-sun-700',
                      )}
                    >
                      {step.done ? <CheckCircle2 className="h-4 w-4" aria-hidden /> : <KeyRound className="h-3.5 w-3.5" aria-hidden />}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[13px] font-semibold text-ink">{step.label}</span>
                      <span className="block truncate text-[11.5px] text-ink-400">{step.description}</span>
                    </span>
                    <ArrowRight className="h-4 w-4 shrink-0 text-ink-300" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </div>
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <section className="card overflow-hidden">
          <div className="flex items-center justify-between gap-3 border-b border-ink/8 bg-paper/35 px-5 py-4">
            <div>
              <h2 className="font-display text-[17px] font-bold tracking-tight text-ink">Recent privileged activity</h2>
              <p className="mt-0.5 text-[12.5px] text-ink-400">Latest entries from the append-only audit trail.</p>
            </div>
            <Button variant="ghost" size="sm" rightIcon={<ArrowRight className="h-3.5 w-3.5" />} onClick={() => navigate('/developer/audit-logs')}>
              All logs
            </Button>
          </div>
          <div className="p-4">
            {logsLoading && logs.length === 0 ? (
              <ListSkeleton rows={4} />
            ) : logs.length === 0 ? (
              <div className="px-1 py-8 text-center">
                <History className="mx-auto h-6 w-6 text-ink-300" aria-hidden />
                <p className="mt-2 text-[13px] font-semibold text-ink">No audit activity yet</p>
                <p className="mt-1 text-[12px] text-ink-400">Privileged actions will be recorded here automatically.</p>
              </div>
            ) : (
              <ul className="space-y-3">
                {logs.map((log) => (
                  <li key={log.id} className="flex items-start gap-3">
                    <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-paper text-ink-400">
                      <Settings className="h-3.5 w-3.5" aria-hidden />
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="line-clamp-2 text-[12.5px] leading-snug text-ink-600">{log.summary}</p>
                      <p className="mt-0.5 text-[11px] text-ink-400">
                        <span className="font-semibold text-ink-500">{log.actorName}</span> · {log.actorRole} · {formatRelative(log.createdAt)}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <section className="card overflow-hidden">
          <div className="border-b border-ink/8 bg-paper/35 px-5 py-4">
            <h2 className="font-display text-[17px] font-bold tracking-tight text-ink">Developer tools</h2>
            <p className="mt-0.5 text-[12.5px] text-ink-400">Restricted capabilities available only to the Developer role.</p>
          </div>
          <div className="grid gap-2.5 p-4 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => navigate('/developer/users')}
              className="flex items-start gap-3 rounded-2xl border border-ink/8 bg-white p-3.5 text-left transition hover:border-ink/20 hover:bg-paper/30"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
                <UserCog className="h-4.5 w-4.5" aria-hidden />
              </span>
              <span>
                <span className="block text-[13px] font-bold text-ink">Users &amp; roles</span>
                <span className="mt-0.5 block text-[11.5px] leading-snug text-ink-400">Assign Admin, Editor or Developer roles</span>
              </span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/developer/settings')}
              className="flex items-start gap-3 rounded-2xl border border-ink/8 bg-white p-3.5 text-left transition hover:border-ink/20 hover:bg-paper/30"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sun-50 text-sun-700">
                <SlidersHorizontal className="h-4.5 w-4.5" aria-hidden />
              </span>
              <span>
                <span className="block text-[13px] font-bold text-ink">System settings</span>
                <span className="mt-0.5 block text-[11.5px] leading-snug text-ink-400">Booking rules, Editor permissions and email delivery</span>
              </span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/admin/inventory')}
              className="flex items-start gap-3 rounded-2xl border border-ink/8 bg-white p-3.5 text-left transition hover:border-ink/20 hover:bg-paper/30"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-leaf-50 text-leaf-700">
                <CarFront className="h-4.5 w-4.5" aria-hidden />
              </span>
              <span>
                <span className="block text-[13px] font-bold text-ink">Operations console</span>
                <span className="mt-0.5 block text-[11.5px] leading-snug text-ink-400">You can also use every Admin screen</span>
              </span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/admin/projects')}
              className="flex items-start gap-3 rounded-2xl border border-ink/8 bg-white p-3.5 text-left transition hover:border-ink/20 hover:bg-paper/30"
            >
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-ink-50 text-sky-ink-700">
                <Building2 className="h-4.5 w-4.5" aria-hidden />
              </span>
              <span>
                <span className="block text-[13px] font-bold text-ink">Projects &amp; blocks</span>
                <span className="mt-0.5 block text-[11.5px] leading-snug text-ink-400">Including deleting projects once empty</span>
              </span>
            </button>
          </div>
          <div className="px-5 pb-5">
            <p className="rounded-xl bg-paper px-3.5 py-2.5 text-[11.5px] leading-relaxed text-ink-400">
              Last account activity recorded {logs[0] ? formatRelative(logs[0].createdAt) : '—'}
              {logs[0] && (tsToMillis(logs[0].createdAt) ?? 0) > 0 ? ` · ${logs[0].actorName}` : ''}. Role and status changes update Firebase Auth claims
              immediately; disabled accounts are signed out on their next request.
            </p>
          </div>
        </section>
      </div>
    </div>
  );
}
