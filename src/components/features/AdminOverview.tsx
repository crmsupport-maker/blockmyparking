import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  BarChart3,
  Building2,
  CarFront,
  CheckCircle2,
  ClipboardList,
  Clock,
  FileSpreadsheet,
  History,
  MessageSquare,
  Settings,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { DonutChart, type ChartDatum } from '@/components/charts/Charts';
import { BookingStatusPill } from '@/components/StatusPills';
import { Button } from '@/components/ui/Button';
import { Alert, Avatar, EmptyState, ListSkeleton, PageHeader, Skeleton, StatCard } from '@/components/ui/primitives';
import { useAuth } from '@/context/AuthContext';
import { useAuditLogs } from '@/hooks/useAdminData';
import { useAllBookings } from '@/hooks/useBookings';
import { useStaffCatalog } from '@/hooks/useCatalog';
import { useAllSlots } from '@/hooks/useSlots';
import { useCustomers } from '@/hooks/useUsers';
import { ACTIVE_BOOKING_STATUSES, SLOT_STATUS_ORDER } from '@/lib/constants';
import { slotStatusChartData } from '@/lib/importExport';
import { cn, formatRelative, pct, tsToMillis } from '@/lib/utils';

export function AdminOverview({ scope }: { scope: 'admin' | 'developer' }) {
  const navigate = useNavigate();
  const { profile } = useAuth();
  const { slots, loading: slotsLoading, error: slotsError } = useAllSlots(true);
  const { bookings, loading: bookingsLoading, error: bookingsError } = useAllBookings(true);
  const { customers, loading: customersLoading } = useCustomers(true);
  const { projects, blocks, basements, loading: catalogLoading } = useStaffCatalog(true);
  const { logs, loading: logsLoading } = useAuditLogs(true, 8);

  const loading = slotsLoading || bookingsLoading || customersLoading;

  const stats = useMemo(() => {
    const byStatus = (status: string) => slots.filter((s) => s.status === status).length;
    const available = byStatus('available');
    const locked = byStatus('locked');
    const pendingSlots = byStatus('pending') + byStatus('approved');
    const allocated = byStatus('allocated') + byStatus('occupied');
    const reserved = byStatus('reserved');
    const unavailable = byStatus('unavailable');
    const activeRequests = bookings.filter((b) => ACTIVE_BOOKING_STATUSES.includes(b.status));
    const assigned = allocated + reserved + unavailable;
    return {
      total: slots.length,
      activeSlots: slots.filter((s) => s.isActive).length,
      available,
      locked,
      pendingSlots,
      allocated,
      reserved,
      unavailable,
      activeRequests: activeRequests.length,
      customers: customers.length,
      activeCustomers: customers.filter((c) => c.status === 'active').length,
      utilisation: pct(assigned, slots.length),
      availabilityRate: pct(available, slots.length),
    };
  }, [slots, bookings, customers]);

  const statusChart: ChartDatum[] = useMemo(() => {
    const raw = slotStatusChartData(slots);
    const order = new Map(SLOT_STATUS_ORDER.map((s, i) => [s, i]));
    return raw
      .sort((a, b) => (order.get(a.status as never) ?? 99) - (order.get(b.status as never) ?? 99))
      .map((d) => ({ label: d.label, value: d.value, color: d.color }));
  }, [slots]);

  const pendingQueue = useMemo(
    () =>
      bookings
        .filter((b) => ACTIVE_BOOKING_STATUSES.includes(b.status))
        .sort((a, b) => (tsToMillis(a.submittedAt) ?? 0) - (tsToMillis(b.submittedAt) ?? 0))
        .slice(0, 6),
    [bookings],
  );

  const projectRows = useMemo(() => {
    return projects.map((project) => {
      const pSlots = slots.filter((s) => s.projectId === project.id);
      const pBookings = bookings.filter((b) => b.projectId === project.id);
      return {
        id: project.id,
        name: project.name,
        code: project.code,
        status: project.status,
        blocks: blocks.filter((b) => b.projectId === project.id).length,
        basements: basements.filter((b) => b.projectId === project.id).length,
        total: pSlots.length,
        available: pSlots.filter((s) => s.status === 'available').length,
        pending: pBookings.filter((b) => ACTIVE_BOOKING_STATUSES.includes(b.status)).length,
        allocated: pSlots.filter((s) => s.status === 'allocated' || s.status === 'occupied').length,
      };
    });
  }, [projects, blocks, basements, slots, bookings]);

  const quickLinks: { label: string; description: string; to: string; icon: typeof ClipboardList; tone: string }[] = [
    {
      label: 'Booking requests',
      description: `${stats.activeRequests} awaiting review or under review`,
      to: '/admin/bookings',
      icon: ClipboardList,
      tone: 'bg-sky-ink-50 text-sky-ink-700',
    },
    {
      label: 'Parking inventory',
      description: `${stats.total} bays · ${stats.available} available`,
      to: '/admin/inventory',
      icon: CarFront,
      tone: 'bg-leaf-50 text-leaf-700',
    },
    {
      label: 'Projects & blocks',
      description: `${projects.length} projects · ${blocks.length} blocks · ${basements.length} basements`,
      to: '/admin/projects',
      icon: Building2,
      tone: 'bg-sun-50 text-sun-700',
    },
    {
      label: 'Customers',
      description: `${stats.customers} registered residents`,
      to: '/admin/customers',
      icon: Users,
      tone: 'bg-brand-50 text-brand-700',
    },
    {
      label: 'Reports & exports',
      description: 'Operational KPIs, trends and workbooks',
      to: '/admin/reports',
      icon: BarChart3,
      tone: 'bg-indigo-50 text-indigo-700',
    },
    {
      label: scope === 'developer' ? 'System settings' : 'Settings',
      description: 'Booking rules, letters and notifications',
      to: scope === 'developer' ? '/developer/settings' : '/admin/settings',
      icon: Settings,
      tone: 'bg-paper text-ink-600',
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={scope === 'developer' ? 'Operations console' : 'Admin console'}
        title={`Welcome back, ${profile?.fullName.split(' ')[0] ?? 'there'}`}
        description="A live view of parking availability, the review queue and resident activity across every project. Everything here updates in real time as residents and staff act."
        actions={
          <>
            <Button variant="outline" leftIcon={<CarFront className="h-4 w-4" />} onClick={() => navigate('/admin/inventory')}>
              Inventory
            </Button>
            <Button variant="primary" leftIcon={<ClipboardList className="h-4 w-4" />} onClick={() => navigate('/admin/bookings')}>
              Review queue
              {stats.activeRequests > 0 ? (
                <span className="ml-1 rounded-full bg-white/20 px-1.5 py-0.5 text-[11px] font-bold leading-none">{stats.activeRequests}</span>
              ) : null}
            </Button>
          </>
        }
      />

      {slotsError || bookingsError ? (
        <Alert tone="error" title="Some live data could not be loaded">
          {slotsError ?? bookingsError}
        </Alert>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Total parking bays"
          value={stats.total}
          hint={`${stats.activeSlots} active · ${stats.total - stats.activeSlots} deactivated`}
          icon={<CarFront />}
          tone="neutral"
          loading={loading}
        />
        <StatCard
          label="Available now"
          value={stats.available}
          hint={`${stats.availabilityRate}% of inventory open to residents`}
          icon={<CheckCircle2 />}
          tone="leaf"
          loading={loading}
        />
        <StatCard
          label="Pending requests"
          value={stats.activeRequests}
          hint={stats.activeRequests > 0 ? 'Submitted or awaiting review — oldest first in queue' : 'Queue is clear'}
          icon={<Clock />}
          tone="sky"
          loading={loading}
        />
        <StatCard
          label="Allocated bays"
          value={stats.allocated}
          hint={`${stats.utilisation}% of bays allocated, reserved or unavailable`}
          icon={<ShieldCheck />}
          tone="rose"
          loading={loading}
        />
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <section className="card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink/8 bg-paper/35 px-5 py-4">
            <div>
              <h2 className="font-display text-[17px] font-bold tracking-tight text-ink">Review queue</h2>
              <p className="mt-0.5 text-[12.5px] text-ink-400">Oldest unreviewed requests first. Open a request to approve, reject, reassign or cancel it.</p>
            </div>
            <Button variant="outline" size="sm" rightIcon={<ArrowRight className="h-3.5 w-3.5" />} onClick={() => navigate('/admin/bookings')}>
              Open queue
            </Button>
          </div>
          <div className="p-4 sm:p-5">
            {bookingsLoading && bookings.length === 0 ? (
              <ListSkeleton rows={4} />
            ) : pendingQueue.length === 0 ? (
              <EmptyState
                icon={<CheckCircle2 className="h-5.5 w-5.5 text-leaf-600" />}
                title="No requests awaiting review"
                description="New resident requests will appear here the moment they are submitted, with the bay held pending your decision."
              />
            ) : (
              <ul className="space-y-2.5">
                {pendingQueue.map((booking) => (
                  <li key={booking.id}>
                    <button
                      type="button"
                      onClick={() => navigate('/admin/bookings')}
                      className="flex w-full flex-col gap-3 rounded-2xl border border-ink/8 bg-white p-3.5 text-left transition hover:border-ink/20 hover:bg-paper/30 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <Avatar name={booking.customerName} tone="brand" className="h-10 w-10 rounded-xl" />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="truncate text-[13.5px] font-bold text-ink">{booking.customerName}</p>
                            <span className="rounded-md bg-paper px-1.5 py-0.5 font-mono text-[10.5px] font-bold text-ink-500">{booking.bookingRef}</span>
                          </div>
                          <p className="mt-0.5 truncate text-[12px] text-ink-400">
                            {booking.projectName} · {booking.blockName} · {booking.basementName} · Bay{' '}
                            <span className="font-semibold text-ink-600">{booking.parkingNumber}</span>
                            {booking.flatNumber ? ` · Flat ${booking.flatNumber}` : ''}
                          </p>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-3 sm:flex-col sm:items-end sm:gap-1.5">
                        <BookingStatusPill status={booking.status} />
                        <span className="text-[11.5px] text-ink-400">Submitted {formatRelative(booking.submittedAt)}</span>
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <section className="card overflow-hidden">
          <div className="border-b border-ink/8 bg-paper/35 px-5 py-4">
            <h2 className="font-display text-[17px] font-bold tracking-tight text-ink">Parking availability</h2>
            <p className="mt-0.5 text-[12.5px] text-ink-400">Every bay by its live status — including deactivated bays marked unavailable.</p>
          </div>
          <div className="p-5">
            {slotsLoading && slots.length === 0 ? (
              <div className="space-y-4">
                <Skeleton className="mx-auto h-44 w-44 rounded-full" />
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-3/4" />
              </div>
            ) : (
              <>
                <DonutChart
                  data={statusChart}
                  height={208}
                  centerValue={stats.total}
                  centerLabel="Total bays"
                  emptyLabel="No parking bays yet"
                  legendClassName="sm:grid-cols-2"
                />
                <div className="mt-4 grid grid-cols-2 gap-2 border-t border-ink/8 pt-4 text-[12px]">
                  <div className="rounded-xl bg-paper/60 px-3 py-2">
                    <p className="text-ink-400">Locked holds</p>
                    <p className="mt-0.5 font-mono text-[15px] font-bold text-ink">{stats.locked}</p>
                  </div>
                  <div className="rounded-xl bg-paper/60 px-3 py-2">
                    <p className="text-ink-400">Pending / approved</p>
                    <p className="mt-0.5 font-mono text-[15px] font-bold text-ink">{stats.pendingSlots}</p>
                  </div>
                  <div className="rounded-xl bg-paper/60 px-3 py-2">
                    <p className="text-ink-400">Reserved</p>
                    <p className="mt-0.5 font-mono text-[15px] font-bold text-ink">{stats.reserved}</p>
                  </div>
                  <div className="rounded-xl bg-paper/60 px-3 py-2">
                    <p className="text-ink-400">Unavailable</p>
                    <p className="mt-0.5 font-mono text-[15px] font-bold text-ink">{stats.unavailable}</p>
                  </div>
                </div>
              </>
            )}
          </div>
        </section>
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <section className="card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink/8 bg-paper/35 px-5 py-4">
            <div>
              <h2 className="font-display text-[17px] font-bold tracking-tight text-ink">Projects at a glance</h2>
              <p className="mt-0.5 text-[12.5px] text-ink-400">Availability per residential project. Manage hierarchy under Projects &amp; blocks.</p>
            </div>
            <Button variant="outline" size="sm" rightIcon={<ArrowRight className="h-3.5 w-3.5" />} onClick={() => navigate('/admin/projects')}>
              Manage projects
            </Button>
          </div>
          {catalogLoading && projects.length === 0 ? (
            <div className="p-5">
              <ListSkeleton rows={2} />
            </div>
          ) : projectRows.length === 0 ? (
            <div className="p-5">
              <EmptyState
                icon={<Building2 className="h-5.5 w-5.5" />}
                title="No residential projects yet"
                description="Create a project, then add its blocks and basements before importing parking bays."
                action={
                  <Button variant="primary" size="sm" onClick={() => navigate('/admin/projects')}>
                    Set up projects
                  </Button>
                }
              />
            </div>
          ) : (
            <div className="scroll-thin overflow-x-auto" role="region" tabIndex={0} aria-label="Booking activity table, scrollable">
              <table className="w-full min-w-[680px] text-left text-[13px]">
                <thead className="border-b border-ink/8 bg-paper/30 text-[11px] font-bold uppercase tracking-[0.08em] text-ink-400">
                  <tr>
                    <th className="px-5 py-3">Project</th>
                    <th className="px-4 py-3 text-right">Bays</th>
                    <th className="px-4 py-3 text-right">Available</th>
                    <th className="px-4 py-3 text-right">Allocated</th>
                    <th className="px-4 py-3 text-right">Pending requests</th>
                    <th className="px-5 py-3">Occupancy</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-ink/6">
                  {projectRows.map((row) => {
                    const occupancy = pct(row.allocated, row.total);
                    return (
                      <tr key={row.id} className="transition-colors hover:bg-paper/30">
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-2.5">
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-paper text-ink-500">
                              <Building2 className="h-4 w-4" aria-hidden />
                            </span>
                            <div className="min-w-0">
                              <p className="truncate text-[13.5px] font-bold text-ink">{row.name}</p>
                              <p className="truncate text-[11.5px] text-ink-400">
                                <span className="font-mono">{row.code}</span> · {row.blocks} block{row.blocks === 1 ? '' : 's'} · {row.basements} basement
                                {row.basements === 1 ? '' : 's'}
                                {row.status !== 'active' ? ' · Inactive' : ''}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3.5 text-right font-mono font-semibold text-ink">{row.total}</td>
                        <td className="px-4 py-3.5 text-right font-mono font-semibold text-leaf-700">{row.available}</td>
                        <td className="px-4 py-3.5 text-right font-mono font-semibold text-rose-700">{row.allocated}</td>
                        <td className="px-4 py-3.5 text-right font-mono font-semibold text-sky-ink-700">{row.pending}</td>
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-2">
                            <div className="h-1.5 w-24 overflow-hidden rounded-full bg-ink/8">
                              <div className={cn('h-full rounded-full bg-rose-500')} style={{ width: `${occupancy}%` }} />
                            </div>
                            <span className="w-9 text-right font-mono text-[11.5px] font-semibold text-ink-500">{occupancy}%</span>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <div className="space-y-5">
          <section className="card overflow-hidden">
            <div className="border-b border-ink/8 bg-paper/35 px-5 py-4">
              <h2 className="font-display text-[17px] font-bold tracking-tight text-ink">Quick actions</h2>
              <p className="mt-0.5 text-[12.5px] text-ink-400">Jump to the tools you use most.</p>
            </div>
            <div className="grid gap-2 p-4 sm:grid-cols-2">
              {quickLinks.map((link) => (
                <button
                  key={link.label}
                  type="button"
                  onClick={() => navigate(link.to)}
                  className="flex items-start gap-3 rounded-2xl border border-ink/8 bg-white p-3 text-left transition hover:border-ink/20 hover:bg-paper/30"
                >
                  <span className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-xl', link.tone)}>
                    <link.icon className="h-4.5 w-4.5" aria-hidden />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[13px] font-bold text-ink">{link.label}</span>
                    <span className="mt-0.5 block text-[11.5px] leading-snug text-ink-400">{link.description}</span>
                  </span>
                </button>
              ))}
            </div>
          </section>

          <section className="card overflow-hidden">
            <div className="flex items-center justify-between gap-3 border-b border-ink/8 bg-paper/35 px-5 py-4">
              <div>
                <h2 className="font-display text-[17px] font-bold tracking-tight text-ink">Recent activity</h2>
                <p className="mt-0.5 text-[12.5px] text-ink-400">Latest privileged actions from the audit trail.</p>
              </div>
              <Button variant="ghost" size="sm" rightIcon={<ArrowRight className="h-3.5 w-3.5" />} onClick={() => navigate(scope === 'developer' ? '/developer/audit-logs' : '/admin/audit-logs')}>
                All logs
              </Button>
            </div>
            <div className="p-4">
              {logsLoading && logs.length === 0 ? (
                <ListSkeleton rows={3} />
              ) : logs.length === 0 ? (
                <div className="px-1 py-6 text-center">
                  <History className="mx-auto h-6 w-6 text-ink-300" aria-hidden />
                  <p className="mt-2 text-[13px] font-semibold text-ink">No audit activity yet</p>
                  <p className="mt-1 text-[12px] text-ink-400">Actions taken by staff and residents will show up here.</p>
                </div>
              ) : (
                <ul className="space-y-3">
                  {logs.map((log) => (
                    <li key={log.id} className="flex items-start gap-3">
                      <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-paper text-ink-400">
                        {/reject|revok|delete|disable/i.test(log.action) ? (
                          <Clock className="h-3.5 w-3.5" aria-hidden />
                        ) : /approve|allocat|created|import/i.test(log.action) ? (
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden />
                        ) : (
                          <History className="h-3.5 w-3.5" aria-hidden />
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="line-clamp-2 text-[12.5px] leading-snug text-ink-600">{log.summary}</p>
                        <p className="mt-0.5 text-[11px] text-ink-400">
                          <span className="font-semibold text-ink-500">{log.actorName}</span> · {formatRelative(log.createdAt)}
                        </p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </section>

          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => navigate('/admin/messages')}
              className="card flex items-center gap-3 p-4 text-left transition hover:border-ink/20"
            >
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-ink-50 text-sky-ink-700">
                <MessageSquare className="h-4.5 w-4.5" aria-hidden />
              </span>
              <span>
                <span className="block text-[13px] font-bold text-ink">Messages</span>
                <span className="text-[11.5px] text-ink-400">Landing page enquiries</span>
              </span>
            </button>
            <button
              type="button"
              onClick={() => navigate('/admin/reports')}
              className="card flex items-center gap-3 p-4 text-left transition hover:border-ink/20"
            >
              <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-leaf-50 text-leaf-700">
                <FileSpreadsheet className="h-4.5 w-4.5" aria-hidden />
              </span>
              <span>
                <span className="block text-[13px] font-bold text-ink">Export data</span>
                <span className="text-[11.5px] text-ink-400">Inventory &amp; bookings</span>
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
