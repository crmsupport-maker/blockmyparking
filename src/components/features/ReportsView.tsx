import { useMemo, useState } from 'react';
import {
  Activity,
  Building2,
  CarFront,
  CheckCircle2,
  Clock,
  Download,
  FileSpreadsheet,
  FileText,
  Gauge,
  Layers,
  Lock,
  TrendingUp,
  Users,
} from 'lucide-react';
import { ColumnChart, DonutChart, TrendChart, type ChartDatum, type TrendRow } from '@/components/charts/Charts';
import { Button } from '@/components/ui/Button';
import { Alert, PageHeader, StatCard } from '@/components/ui/primitives';
import { useAuth } from '@/context/AuthContext';
import { useSettings } from '@/hooks/useAdminData';
import { useAllBookings } from '@/hooks/useBookings';
import { useStaffCatalog } from '@/hooks/useCatalog';
import { useAllSlots } from '@/hooks/useSlots';
import { useCustomers } from '@/hooks/useUsers';
import {
  ACTIVE_BOOKING_STATUSES,
  ALLOCATED_BOOKING_STATUSES,
  BOOKING_STATUS_META,
  BOOKING_STATUS_ORDER,
  SLOT_STATUS_META,
  SLOT_STATUS_ORDER,
} from '@/lib/constants';
import {
  bookingsToRows,
  customersToRows,
  exportRowsToCsv,
  exportRowsToXlsx,
  slotStatusChartData,
  slotsToRows,
} from '@/lib/importExport';
import { cn, pct, tsToMillis } from '@/lib/utils';
import type { BookingStatus } from '@/types';

const BOOKING_COLORS: Record<BookingStatus, string> = {
  submitted: '#3B82F6',
  pending_review: '#6366F1',
  approved: '#10B981',
  allocated: '#059669',
  occupied: '#64748B',
  rejected: '#EF4444',
  expired: '#F59E0B',
  cancelled: '#94A3B8',
};

function lastSixMonths(): { key: string; label: string }[] {
  const now = new Date();
  const months: { key: string; label: string }[] = [];
  for (let i = 5; i >= 0; i -= 1) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    months.push({
      key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`,
      label: d.toLocaleString('en-IN', { month: 'short' }),
    });
  }
  return months;
}

function monthKey(value: unknown): string | null {
  const ms = tsToMillis(value);
  if (ms === null) return null;
  const d = new Date(ms);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export interface ReportsViewProps {
  scope: 'admin' | 'editor';
  eyebrow?: string;
  title?: string;
  description?: string;
}

export function ReportsView({ scope, eyebrow, title, description }: ReportsViewProps) {
  const { role, hasPerm } = useAuth();
  const { settings } = useSettings(true);
  const { slots, loading: slotsLoading, error: slotsError } = useAllSlots(true);
  const { bookings, loading: bookingsLoading, error: bookingsError } = useAllBookings(true);
  const { customers, loading: customersLoading, error: customersError } = useCustomers(true);
  const { projects, blocks, loading: catalogLoading } = useStaffCatalog(true);
  const [projectFilter, setProjectFilter] = useState<string>('all');

  const canExport = hasPerm('reports.export');
  const loading = slotsLoading || bookingsLoading || customersLoading;

  const scopedSlots = useMemo(
    () => (projectFilter === 'all' ? slots : slots.filter((s) => s.projectId === projectFilter)),
    [slots, projectFilter],
  );
  const scopedBookings = useMemo(
    () => (projectFilter === 'all' ? bookings : bookings.filter((b) => b.projectId === projectFilter)),
    [bookings, projectFilter],
  );
  const scopedCustomers = useMemo(
    () => (projectFilter === 'all' ? customers : customers.filter((c) => c.projectId === projectFilter)),
    [customers, projectFilter],
  );

  const stats = useMemo(() => {
    const count = (status: string) => scopedSlots.filter((s) => s.status === status).length;
    const available = count('available');
    const locked = count('locked');
    const pending = count('pending') + count('approved');
    const allocated = count('allocated') + count('occupied');
    const reserved = count('reserved');
    const unavailable = count('unavailable');
    const activeBookings = scopedBookings.filter((b) => ACTIVE_BOOKING_STATUSES.includes(b.status));
    const allottedBookings = scopedBookings.filter((b) => ALLOCATED_BOOKING_STATUSES.includes(b.status));
    const closed = scopedBookings.filter((b) => ['rejected', 'expired', 'cancelled'].includes(b.status));
    return {
      total: scopedSlots.length,
      available,
      locked,
      pending,
      allocated,
      reserved,
      unavailable,
      activeBookings: activeBookings.length,
      allottedBookings: allottedBookings.length,
      closed: closed.length,
      utilization: pct(allocated + count('approved'), scopedSlots.length || 0),
      availabilityRate: pct(available, scopedSlots.length || 0),
      pendingReview: scopedBookings.filter((b) => ['submitted', 'pending_review'].includes(b.status)).length,
    };
  }, [scopedSlots, scopedBookings]);

  const statusData: ChartDatum[] = useMemo(
    () => slotStatusChartData(scopedSlots).map((d) => ({ label: d.label, value: d.value, color: d.color })),
    [scopedSlots],
  );

  const bookingStatusData: ChartDatum[] = useMemo(
    () =>
      BOOKING_STATUS_ORDER.map((status) => ({
        label: BOOKING_STATUS_META[status].label,
        value: scopedBookings.filter((b) => b.status === status).length,
        color: BOOKING_COLORS[status],
      })).filter((d) => d.value > 0),
    [scopedBookings],
  );

  const trendData: TrendRow[] = useMemo(() => {
    const months = lastSixMonths();
    const rows = new Map<string, TrendRow>(
      months.map((m) => [m.key, { label: m.label, submitted: 0, allotted: 0 }]),
    );
    for (const b of scopedBookings) {
      const key = monthKey(b.submittedAt);
      const row = key ? rows.get(key) : undefined;
      if (!row) continue;
      row.submitted = (row.submitted as number) + 1;
      if (ALLOCATED_BOOKING_STATUSES.includes(b.status)) row.allotted = (row.allotted as number) + 1;
    }
    return months.map((m) => rows.get(m.key) as TrendRow);
  }, [scopedBookings]);

  const blockRows = useMemo(() => {
    const blockName = (id: string) => blocks.find((b) => b.id === id)?.name ?? 'Unknown block';
    const projectName = (id: string) => projects.find((p) => p.id === id)?.name ?? '';
    const groups = new Map<string, typeof scopedSlots>();
    for (const slot of scopedSlots) {
      const list = groups.get(slot.blockId) ?? [];
      list.push(slot);
      groups.set(slot.blockId, list);
    }
    return Array.from(groups.entries())
      .map(([blockId, list]) => {
        const first = list[0];
        const available = list.filter((s) => s.status === 'available').length;
        const held = list.filter((s) => s.status === 'locked').length;
        const pending = list.filter((s) => ['pending', 'approved'].includes(s.status)).length;
        const occupied = list.filter((s) => ['allocated', 'occupied'].includes(s.status)).length;
        const other = list.length - available - held - pending - occupied;
        return {
          blockId,
          name: projectFilter === 'all' ? `${projectName(first.projectId)} · ${blockName(blockId)}` : blockName(blockId),
          total: list.length,
          available,
          held,
          pending,
          occupied,
          other,
          availabilityRate: pct(available, list.length || 0),
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [scopedSlots, blocks, projects, projectFilter]);

  const exportBase = `bmp-${scope}-report-${new Date().toISOString().slice(0, 10)}`;
  const exportSlots = (format: 'xlsx' | 'csv') => {
    const rows = slotsToRows(scopedSlots);
    if (format === 'csv') exportRowsToCsv(`${exportBase}-parking-slots.csv`, rows);
    else void exportRowsToXlsx(`${exportBase}-parking-slots.xlsx`, 'Parking slots', rows);
  };
  const exportBookings = (format: 'xlsx' | 'csv') => {
    const rows = bookingsToRows(scopedBookings);
    if (format === 'csv') exportRowsToCsv(`${exportBase}-booking-requests.csv`, rows);
    else void exportRowsToXlsx(`${exportBase}-booking-requests.xlsx`, 'Booking requests', rows);
  };
  const exportCustomers = (format: 'xlsx' | 'csv') => {
    const rows = customersToRows(scopedCustomers);
    if (format === 'csv') exportRowsToCsv(`${exportBase}-customers.csv`, rows);
    else void exportRowsToXlsx(`${exportBase}-customers.xlsx`, 'Customers', rows);
  };

  const editorReportsDisabled = role === 'editor' && !settings.permissions.editorCanViewReports;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow={eyebrow ?? 'Insights'}
        title={title ?? 'Reports & analytics'}
        description={
          description ??
          'Occupancy, request pipeline and resident activity across the parking inventory. Charts update live from Firestore.'
        }
        actions={
          <div className="flex items-center gap-2">
            <label htmlFor="report-project" className="sr-only">
              Filter by project
            </label>
            <select
              id="report-project"
              value={projectFilter}
              onChange={(e) => setProjectFilter(e.target.value)}
              className="field-select h-10 w-[200px] text-[13px]"
              disabled={catalogLoading}
            >
              <option value="all">All projects</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        }
      />

      {editorReportsDisabled ? (
        <Alert tone="warning" title="Reports are switched off for Editors">
          The Developer has disabled report access for Editor accounts. Ask a Developer to enable it under Editor permissions.
        </Alert>
      ) : null}

      {slotsError || bookingsError || customersError ? (
        <Alert tone="error" title="Some live data could not be loaded">
          {[slotsError, bookingsError, customersError].filter(Boolean).join(' ')}
        </Alert>
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Total bays"
          value={stats.total}
          hint={`${stats.available} available (${stats.availabilityRate}%)`}
          icon={<CarFront />}
          tone="sky"
          loading={loading}
        />
        <StatCard
          label="Allocated / occupied"
          value={stats.allocated}
          hint={`${stats.utilization}% of bays currently allotted or occupied`}
          icon={<Lock />}
          tone="rose"
          loading={loading}
        />
        <StatCard
          label="Pending requests"
          value={stats.activeBookings}
          hint={`${stats.pendingReview} awaiting a society decision`}
          icon={<Clock />}
          tone="sun"
          loading={loading}
        />
        <StatCard
          label="Residents"
          value={scopedCustomers.length}
          hint={`${stats.allottedBookings} allotted request${stats.allottedBookings === 1 ? '' : 's'} in total`}
          icon={<Users />}
          tone="leaf"
          loading={loading}
        />
      </div>

      <div className="grid gap-5 xl:grid-cols-[0.95fr_1.05fr]">
        <section className="card p-5 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-[18px] font-bold tracking-tight text-ink">Parking status mix</h2>
              <p className="mt-0.5 text-[12.5px] text-ink-400">Live distribution across the {stats.total} bays in scope.</p>
            </div>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
              <Gauge className="h-4.5 w-4.5" aria-hidden />
            </span>
          </div>
          <div className="mt-4">
            <DonutChart data={statusData} centerValue={stats.total} centerLabel="Total bays" emptyLabel="No parking bays in scope" />
          </div>
        </section>

        <section className="card p-5 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-[18px] font-bold tracking-tight text-ink">Request pipeline</h2>
              <p className="mt-0.5 text-[12.5px] text-ink-400">Every booking request in scope by its current lifecycle status.</p>
            </div>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-sky-ink-50 text-sky-ink-700">
              <Activity className="h-4.5 w-4.5" aria-hidden />
            </span>
          </div>
          <div className="mt-4">
            <ColumnChart data={bookingStatusData} emptyLabel="No booking requests yet" />
          </div>
        </section>
      </div>

      <div className="grid gap-5 xl:grid-cols-[1.2fr_0.8fr]">
        <section className="card p-5 sm:p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="font-display text-[18px] font-bold tracking-tight text-ink">Request activity — last 6 months</h2>
              <p className="mt-0.5 text-[12.5px] text-ink-400">Requests submitted compared with successfully allotted requests.</p>
            </div>
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-leaf-50 text-leaf-700">
              <TrendingUp className="h-4.5 w-4.5" aria-hidden />
            </span>
          </div>
          <div className="mt-4">
            <TrendChart
              data={trendData}
              series={[
                { key: 'submitted', label: 'Submitted', color: '#3B82F6' },
                { key: 'allotted', label: 'Allotted', color: '#059669' },
              ]}
            />
          </div>
        </section>

        <section className="card p-5 sm:p-6">
          <h2 className="font-display text-[18px] font-bold tracking-tight text-ink">Block-wise availability</h2>
          <p className="mt-0.5 text-[12.5px] text-ink-400">Compare open bays, holds and allotments per block.</p>
          {blockRows.length === 0 ? (
            <div className="mt-5 rounded-2xl border border-dashed border-ink/12 bg-paper/40 px-4 py-10 text-center">
              <Building2 className="mx-auto h-6 w-6 text-ink-300" aria-hidden />
              <p className="mt-2 text-sm font-semibold text-ink-500">No blocks with parking in scope</p>
            </div>
          ) : (
            <div className="scroll-thin mt-4 max-h-[330px] space-y-3 overflow-y-auto pr-1">
              {blockRows.map((row) => (
                <div key={row.blockId} className="rounded-2xl border border-ink/8 bg-paper/35 p-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-[13px] font-bold text-ink">{row.name}</p>
                    <span className="shrink-0 font-mono text-[11.5px] font-semibold text-ink-500">{row.total} bays</span>
                  </div>
                  <div className="mt-2.5 flex h-2.5 overflow-hidden rounded-full bg-ink/8" aria-hidden>
                    {row.available > 0 ? (
                      <span style={{ width: `${pct(row.available, row.total)}%`, backgroundColor: SLOT_STATUS_META.available.hex }} />
                    ) : null}
                    {row.held > 0 ? (
                      <span style={{ width: `${pct(row.held, row.total)}%`, backgroundColor: SLOT_STATUS_META.locked.hex }} />
                    ) : null}
                    {row.pending > 0 ? (
                      <span style={{ width: `${pct(row.pending, row.total)}%`, backgroundColor: SLOT_STATUS_META.pending.hex }} />
                    ) : null}
                    {row.occupied > 0 ? (
                      <span style={{ width: `${pct(row.occupied, row.total)}%`, backgroundColor: SLOT_STATUS_META.allocated.hex }} />
                    ) : null}
                    {row.other > 0 ? (
                      <span style={{ width: `${pct(row.other, row.total)}%`, backgroundColor: SLOT_STATUS_META.reserved.hex }} />
                    ) : null}
                  </div>
                  <div className="mt-2 flex flex-wrap gap-x-3.5 gap-y-1 text-[11px] text-ink-500">
                    <span>
                      <span className="font-bold text-leaf-700">{row.available}</span> available
                    </span>
                    <span>
                      <span className="font-bold text-sun-700">{row.held}</span> on hold
                    </span>
                    <span>
                      <span className="font-bold text-sky-ink-700">{row.pending}</span> pending
                    </span>
                    <span>
                      <span className="font-bold text-rose-700">{row.occupied}</span> allotted
                    </span>
                    <span className="ml-auto font-semibold text-ink-500">{row.availabilityRate}% open</span>
                  </div>
                </div>
              ))}
            </div>
          )}
          <div className="mt-3 flex flex-wrap gap-x-3 gap-y-1.5 border-t border-ink/6 pt-3 text-[10.5px] font-medium text-ink-400">
            {SLOT_STATUS_ORDER.slice(0, 5).map((s) => (
              <span key={s} className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-[3px]" style={{ backgroundColor: SLOT_STATUS_META[s].hex }} aria-hidden />
                {SLOT_STATUS_META[s].short}
              </span>
            ))}
          </div>
        </section>
      </div>

      {/* Export centre */}
      <section className="card overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-ink/8 bg-paper/40 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white text-brand-700 shadow-sm ring-1 ring-ink/8">
              <Download className="h-4.5 w-4.5" aria-hidden />
            </span>
            <div>
              <h2 className="font-display text-[17px] font-bold tracking-tight text-ink">Export centre</h2>
              <p className="text-[12.5px] text-ink-400">
                Download the filtered dataset as Excel or CSV — {projectFilter === 'all' ? 'all projects' : projects.find((p) => p.id === projectFilter)?.name ?? 'selected project'}.
              </p>
            </div>
          </div>
          {!canExport ? (
            <span className="inline-flex items-center gap-1.5 rounded-full border border-ink/10 bg-white px-3 py-1.5 text-[11.5px] font-semibold text-ink-500">
              <Lock className="h-3.5 w-3.5" aria-hidden /> Export limited to Admins & Developers
            </span>
          ) : null}
        </div>
        <div className="grid gap-4 p-5 sm:grid-cols-3 sm:p-6">
          {[
            {
              title: 'Parking slots',
              count: scopedSlots.length,
              icon: CarFront,
              tone: 'bg-leaf-50 text-leaf-700',
              onXlsx: () => exportSlots('xlsx'),
              onCsv: () => exportSlots('csv'),
            },
            {
              title: 'Booking requests',
              count: scopedBookings.length,
              icon: FileText,
              tone: 'bg-sky-ink-50 text-sky-ink-700',
              onXlsx: () => exportBookings('xlsx'),
              onCsv: () => exportBookings('csv'),
            },
            {
              title: 'Customers',
              count: scopedCustomers.length,
              icon: Users,
              tone: 'bg-brand-50 text-brand-700',
              onXlsx: () => exportCustomers('xlsx'),
              onCsv: () => exportCustomers('csv'),
            },
          ].map((item) => (
            <div key={item.title} className="rounded-2xl border border-ink/8 bg-paper/30 p-4">
              <div className="flex items-center gap-3">
                <span className={cn('flex h-9 w-9 items-center justify-center rounded-xl', item.tone)}>
                  <item.icon className="h-4 w-4" aria-hidden />
                </span>
                <div>
                  <p className="text-[13.5px] font-bold text-ink">{item.title}</p>
                  <p className="text-[11.5px] text-ink-400">{item.count} rows in current scope</p>
                </div>
              </div>
              <div className="mt-3.5 flex flex-wrap gap-2">
                <Button size="sm" variant="dark" disabled={!canExport || item.count === 0} onClick={item.onXlsx} leftIcon={<FileSpreadsheet className="h-3.5 w-3.5" />}>
                  Excel
                </Button>
                <Button size="sm" variant="outline" disabled={!canExport || item.count === 0} onClick={item.onCsv} leftIcon={<Download className="h-3.5 w-3.5" />}>
                  CSV
                </Button>
              </div>
            </div>
          ))}
        </div>
        {canExport ? (
          <div className="flex items-start gap-2.5 border-t border-ink/8 bg-paper/30 px-5 py-3 text-[12px] leading-relaxed text-ink-400 sm:px-6">
            <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-leaf-600" aria-hidden />
            Exports include the columns shown in the tables across BMP and are generated in your browser from live data. Exporting is recorded in
            the console, and files should be stored according to your society’s data-handling policy.
          </div>
        ) : null}
      </section>

      {loading ? (
        <p className="flex items-center gap-2 text-[12.5px] text-ink-400">
          <Layers className="h-3.5 w-3.5 animate-pulse" aria-hidden /> Syncing live metrics…
        </p>
      ) : null}
    </div>
  );
}
