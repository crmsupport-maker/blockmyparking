import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  BarChart3,
  CarFront,
  CheckCircle2,
  ClipboardList,
  Clock,
  FileUp,
  Info,
  Lock,
  ShieldCheck,
  Users,
} from 'lucide-react';
import { DonutChart, type ChartDatum } from '@/components/charts/Charts';
import { BookingStatusPill } from '@/components/StatusPills';
import { Button } from '@/components/ui/Button';
import { Alert, Avatar, EmptyState, ListSkeleton, PageHeader, Skeleton, StatCard } from '@/components/ui/primitives';
import { useAuth } from '@/context/AuthContext';
import { useSettings } from '@/hooks/useAdminData';
import { useAllBookings } from '@/hooks/useBookings';
import { useAllSlots } from '@/hooks/useSlots';
import { useCustomers } from '@/hooks/useUsers';
import { ACTIVE_BOOKING_STATUSES, SLOT_STATUS_ORDER } from '@/lib/constants';
import { slotStatusChartData } from '@/lib/importExport';
import { cn, formatRelative, pct, tsToMillis } from '@/lib/utils';

export function EditorOverview() {
  const navigate = useNavigate();
  const { profile } = useAuth();
  const { settings } = useSettings(true);
  const { slots, loading: slotsLoading, error: slotsError } = useAllSlots(true);
  const { bookings, loading: bookingsLoading, error: bookingsError } = useAllBookings(true);
  const { customers, loading: customersLoading } = useCustomers(true);

  const perms = settings.permissions;
  const canReview = perms.editorCanReviewBookings;
  const canInventory = perms.editorCanManageInventory;
  const canUpload = perms.editorCanUploadDocuments;
  const canReports = perms.editorCanViewReports;

  const loading = slotsLoading || bookingsLoading || customersLoading;

  const stats = useMemo(() => {
    const available = slots.filter((s) => s.status === 'available').length;
    const allocated = slots.filter((s) => s.status === 'allocated' || s.status === 'occupied').length;
    const pending = bookings.filter((b) => ACTIVE_BOOKING_STATUSES.includes(b.status));
    return {
      total: slots.length,
      available,
      allocated,
      pending: pending.length,
      customers: customers.length,
      activeCustomers: customers.filter((c) => c.status === 'active').length,
      approvedRecent: bookings.filter((b) => b.status === 'allocated' || b.status === 'approved').length,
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
        .slice(0, 5),
    [bookings],
  );

  const abilities: { label: string; description: string; allowed: boolean }[] = [
    {
      label: 'Review booking requests',
      description: canReview
        ? 'Open submitted requests and add review notes. Approvals and rejections stay with Admins.'
        : 'Switched off by the Developer. You can still view the queue but cannot annotate requests.',
      allowed: canReview,
    },
    {
      label: 'Manage parking inventory',
      description: canInventory
        ? 'Add and edit bays. Bulk import, deletion and status overrides remain Admin-only.'
        : 'Switched off by the Developer. Inventory is read-only for you.',
      allowed: canInventory,
    },
    {
      label: 'Manage customer records',
      description: 'View residents, update contact details and projects, and disable or delete accounts without active bookings.',
      allowed: true,
    },
    {
      label: 'Upload customer documents',
      description: canUpload
        ? 'Add private files to a resident’s document vault with an audit trail.'
        : 'Switched off by the Developer. Document uploads are disabled for Editors.',
      allowed: canUpload,
    },
    {
      label: 'View reports',
      description: canReports ? 'See live operational KPIs and availability trends in the Reports section.' : 'Switched off by the Developer.',
      allowed: canReports,
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Editor workspace"
        title={`Welcome back, ${profile?.fullName.split(' ')[0] ?? 'there'}`}
        description="Your day-to-day front-desk view: review incoming parking requests, keep the inventory accurate and help residents with their records. Your available tools depend on the permissions the Developer has enabled."
        actions={
          <>
            <Button variant="outline" leftIcon={<CarFront className="h-4 w-4" />} onClick={() => navigate('/editor/inventory')}>
              Inventory
            </Button>
            <Button variant="primary" leftIcon={<ClipboardList className="h-4 w-4" />} onClick={() => navigate('/editor/bookings')}>
              Booking requests
              {canReview && stats.pending > 0 ? (
                <span className="ml-1 rounded-full bg-white/20 px-1.5 py-0.5 text-[11px] font-bold leading-none">{stats.pending}</span>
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

      {!canReview && !canInventory ? (
        <Alert tone="warning" title="Your operational permissions are currently limited">
          Booking review and inventory management have both been switched off by the Developer. You can still view data and help maintain customer
          records. Contact an Admin or Developer if you need these tools re-enabled.
        </Alert>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Pending requests"
          value={stats.pending}
          hint={canReview ? 'Oldest unreviewed requests first' : 'Review access is switched off'}
          icon={<Clock />}
          tone="sky"
          loading={loading}
        />
        <StatCard
          label="Available bays"
          value={stats.available}
          hint={`${pct(stats.available, stats.total)}% of ${stats.total} bays ready to request`}
          icon={<CheckCircle2 />}
          tone="leaf"
          loading={loading}
        />
        <StatCard
          label="Allocated bays"
          value={stats.allocated}
          hint={`${stats.approvedRecent} approved or active allocation records`}
          icon={<ShieldCheck />}
          tone="rose"
          loading={loading}
        />
        <StatCard
          label="Registered residents"
          value={stats.customers}
          hint={`${stats.activeCustomers} active customer account${stats.activeCustomers === 1 ? '' : 's'}`}
          icon={<Users />}
          tone="brand"
          loading={loading}
        />
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)]">
        <section className="card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ink/8 bg-paper/35 px-5 py-4">
            <div>
              <h2 className="font-display text-[17px] font-bold tracking-tight text-ink">Requests awaiting attention</h2>
              <p className="mt-0.5 text-[12.5px] text-ink-400">
                {canReview
                  ? 'Open the queue to open a request for review or leave a note for the Admin team.'
                  : 'You can see the queue, but reviewing is currently disabled for Editors.'}
              </p>
            </div>
            <Button variant="outline" size="sm" rightIcon={<ArrowRight className="h-3.5 w-3.5" />} onClick={() => navigate('/editor/bookings')}>
              Open queue
            </Button>
          </div>
          <div className="p-4 sm:p-5">
            {bookingsLoading && bookings.length === 0 ? (
              <ListSkeleton rows={4} />
            ) : pendingQueue.length === 0 ? (
              <EmptyState
                icon={<CheckCircle2 className="h-5.5 w-5.5 text-leaf-600" />}
                title="Nothing waiting for review"
                description="When residents submit parking requests they appear here instantly with the bay held until a decision is made."
              />
            ) : (
              <ul className="space-y-2.5">
                {pendingQueue.map((booking) => (
                  <li key={booking.id}>
                    <button
                      type="button"
                      onClick={() => navigate('/editor/bookings')}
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
            <h2 className="font-display text-[17px] font-bold tracking-tight text-ink">Inventory status</h2>
            <p className="mt-0.5 text-[12.5px] text-ink-400">A live snapshot across every project and basement.</p>
          </div>
          <div className="p-5">
            {slotsLoading && slots.length === 0 ? (
              <div className="space-y-4">
                <Skeleton className="mx-auto h-44 w-44 rounded-full" />
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-3/4" />
              </div>
            ) : (
              <DonutChart
                data={statusChart}
                height={204}
                centerValue={stats.total}
                centerLabel="Total bays"
                emptyLabel="No parking bays yet"
                legendClassName="sm:grid-cols-2"
              />
            )}
            <Button
              variant="outline"
              className="mt-4 w-full"
              leftIcon={<CarFront className="h-4 w-4" />}
              onClick={() => navigate('/editor/inventory')}
            >
              {canInventory ? 'Open inventory manager' : 'View inventory'}
            </Button>
          </div>
        </section>
      </div>

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <section className="card overflow-hidden">
          <div className="border-b border-ink/8 bg-paper/35 px-5 py-4">
            <h2 className="font-display text-[17px] font-bold tracking-tight text-ink">Your workspace</h2>
            <p className="mt-0.5 text-[12.5px] text-ink-400">Enabled Editor permissions and the tools they unlock.</p>
          </div>
          <div className="space-y-2.5 p-4">
            {abilities.map((item) => (
              <div
                key={item.label}
                className={cn(
                  'flex items-start gap-3 rounded-2xl border p-3.5',
                  item.allowed ? 'border-leaf-200/70 bg-leaf-50/40' : 'border-ink/8 bg-paper/40',
                )}
              >
                <span
                  className={cn(
                    'mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl',
                    item.allowed ? 'bg-white text-leaf-700 ring-1 ring-leaf-200' : 'bg-white text-ink-400 ring-1 ring-ink/8',
                  )}
                >
                  {item.allowed ? <CheckCircle2 className="h-4 w-4" aria-hidden /> : <Lock className="h-4 w-4" aria-hidden />}
                </span>
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-2 text-[13px] font-bold text-ink">
                    {item.label}
                    <span
                      className={cn(
                        'rounded-full border px-2 py-0.5 text-[10.5px] font-semibold leading-none',
                        item.allowed ? 'border-leaf-200 bg-white text-leaf-800' : 'border-ink/10 bg-white text-ink-400',
                      )}
                    >
                      {item.allowed ? 'Enabled' : 'Disabled'}
                    </span>
                  </p>
                  <p className="mt-1 text-[12px] leading-relaxed text-ink-500">{item.description}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        <div className="space-y-5">
          <section className="card overflow-hidden">
            <div className="border-b border-ink/8 bg-paper/35 px-5 py-4">
              <h2 className="font-display text-[17px] font-bold tracking-tight text-ink">Quick actions</h2>
              <p className="mt-0.5 text-[12.5px] text-ink-400">Shortcuts to the tools available to you.</p>
            </div>
            <div className="grid gap-2.5 p-4 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => navigate('/editor/bookings')}
                className="flex items-start gap-3 rounded-2xl border border-ink/8 bg-white p-3.5 text-left transition hover:border-ink/20 hover:bg-paper/30"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-ink-50 text-sky-ink-700">
                  <ClipboardList className="h-4.5 w-4.5" aria-hidden />
                </span>
                <span>
                  <span className="block text-[13px] font-bold text-ink">Booking requests</span>
                  <span className="mt-0.5 block text-[11.5px] leading-snug text-ink-400">
                    {canReview ? 'Review and annotate incoming requests' : 'View-only queue'}
                  </span>
                </span>
              </button>
              <button
                type="button"
                onClick={() => navigate('/editor/inventory')}
                className="flex items-start gap-3 rounded-2xl border border-ink/8 bg-white p-3.5 text-left transition hover:border-ink/20 hover:bg-paper/30"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-leaf-50 text-leaf-700">
                  <CarFront className="h-4.5 w-4.5" aria-hidden />
                </span>
                <span>
                  <span className="block text-[13px] font-bold text-ink">Parking inventory</span>
                  <span className="mt-0.5 block text-[11.5px] leading-snug text-ink-400">
                    {canInventory ? 'Search bays and update individual slots' : 'Search and inspect bays'}
                  </span>
                </span>
              </button>
              <button
                type="button"
                onClick={() => navigate('/editor/customers')}
                className="flex items-start gap-3 rounded-2xl border border-ink/8 bg-white p-3.5 text-left transition hover:border-ink/20 hover:bg-paper/30"
              >
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
                  <Users className="h-4.5 w-4.5" aria-hidden />
                </span>
                <span>
                  <span className="block text-[13px] font-bold text-ink">Customers</span>
                  <span className="mt-0.5 block text-[11.5px] leading-snug text-ink-400">
                    {canUpload ? 'Update records and upload documents' : 'Update customer records'}
                  </span>
                </span>
              </button>
              {canReports ? (
                <button
                  type="button"
                  onClick={() => navigate('/editor/reports')}
                  className="flex items-start gap-3 rounded-2xl border border-ink/8 bg-white p-3.5 text-left transition hover:border-ink/20 hover:bg-paper/30"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sun-50 text-sun-700">
                    <BarChart3 className="h-4.5 w-4.5" aria-hidden />
                  </span>
                  <span>
                    <span className="block text-[13px] font-bold text-ink">Reports</span>
                    <span className="mt-0.5 block text-[11.5px] leading-snug text-ink-400">Live operational KPIs and trends</span>
                  </span>
                </button>
              ) : (
                <div className="flex items-start gap-3 rounded-2xl border border-dashed border-ink/10 bg-paper/30 p-3.5">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-ink-300 ring-1 ring-ink/8">
                    <Lock className="h-4 w-4" aria-hidden />
                  </span>
                  <span>
                    <span className="block text-[13px] font-bold text-ink-400">Reports disabled</span>
                    <span className="mt-0.5 block text-[11.5px] leading-snug text-ink-400">Enabled by a Developer in system settings.</span>
                  </span>
                </div>
              )}
            </div>
          </section>

          <Alert tone="info" title="What stays with Admins and Developers" action={<Info className="h-4 w-4 text-sky-ink-700" aria-hidden />}>
            Approving or rejecting requests, revoking or reassigning allocations, deleting bays, bulk import, status overrides, exports and
            changing settings are always reserved for Admins and Developers — even when your Editor tools are enabled.
          </Alert>

          <p className="flex items-center gap-2 px-1 text-[11.5px] text-ink-400">
            {canUpload ? <FileUp className="h-3.5 w-3.5" aria-hidden /> : <ShieldCheck className="h-3.5 w-3.5" aria-hidden />}
            Permissions update live as soon as a Developer saves them.
          </p>
        </div>
      </div>
    </div>
  );
}
