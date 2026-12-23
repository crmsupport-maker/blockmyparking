import { useEffect, useMemo, useState } from 'react';
import { Box, CarFront, LayoutGrid, MapPin, Search, SlidersHorizontal } from 'lucide-react';
import { SLOT_STATUS_META, SLOT_STATUS_ORDER, SLOT_TYPE_META, SLOT_TYPE_ORDER } from '@/lib/constants';
import { cn, groupBy } from '@/lib/utils';
import type { SlotDoc, SlotStatus, SlotType } from '@/types';
import { ListSkeleton } from './ui/primitives';
import { SlotTile } from './ParkingSlot';
import { Parking3DView } from './Parking3DView';

type StatusFilter = 'all' | 'mine' | SlotStatus;

export interface ParkingLayoutProps {
  slots: SlotDoc[];
  mode: 'customer' | 'staff';
  currentUserId?: string | null;
  selectedSlotId?: string | null;
  onSelect?: (slot: SlotDoc) => void;
  loading?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  filterable?: boolean;
  className?: string;
}

function isMine(slot: SlotDoc, uid?: string | null): boolean {
  if (!uid) return false;
  return slot.lockedBy === uid || slot.pendingUserId === uid || slot.allocatedTo === uid;
}

export function ParkingLayout({
  slots,
  mode,
  currentUserId,
  selectedSlotId,
  onSelect,
  loading = false,
  emptyTitle = 'No parking slots here yet',
  emptyDescription = 'Parking spaces added to this basement will appear on the layout automatically.',
  filterable = true,
  className,
}: ParkingLayoutProps) {
  const [now, setNow] = useState(() => Date.now());
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<SlotType | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [view, setView] = useState<'board' | '3d'>('board');

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const statusCounts = useMemo(() => {
    const counts: Partial<Record<SlotStatus, number>> = {};
    for (const slot of slots) counts[slot.status] = (counts[slot.status] ?? 0) + 1;
    return counts;
  }, [slots]);

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return slots.filter((slot) => {
      if (typeFilter !== 'all' && slot.slotType !== typeFilter) return false;
      if (statusFilter === 'mine') {
        if (!isMine(slot, currentUserId)) return false;
      } else if (statusFilter !== 'all' && slot.status !== statusFilter) {
        return false;
      }
      if (needle && !`${slot.parkingNumber} ${slot.parkingId}`.toLowerCase().includes(needle)) return false;
      return true;
    });
  }, [slots, search, typeFilter, statusFilter, currentUserId]);

  const zones = useMemo(() => {
    const grouped = groupBy(visible, (s) => s.floorOrZone || 'Zone A');
    return Object.entries(grouped)
      .sort(([a], [b]) => a.localeCompare(b, undefined, { numeric: true }))
      .map(([zone, items]) => {
        const maxRow = Math.max(...items.map((s) => s.row), 1);
        const maxCol = Math.max(...items.map((s) => s.col), 1);
        const available = items.filter((s) => s.status === 'available').length;
        return { zone, items, maxRow, maxCol, available };
      });
  }, [visible]);

  if (loading) {
    return (
      <div className={cn('space-y-4', className)}>
        <ListSkeleton rows={3} />
      </div>
    );
  }

  if (slots.length === 0) {
    return (
      <div className={cn('card flex flex-col items-center justify-center px-6 py-14 text-center', className)}>
        <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-lg bg-paper text-ink-400">
          <CarFront className="h-6 w-6" aria-hidden />
        </div>
        <h3 className="text-base font-semibold text-ink">{emptyTitle}</h3>
        <p className="mt-1.5 max-w-md text-sm leading-relaxed text-ink-400">{emptyDescription}</p>
      </div>
    );
  }

  const statusOptions: { value: StatusFilter; label: string }[] =
    mode === 'customer'
      ? [
          { value: 'all', label: 'All parking' },
          { value: 'available', label: 'Available now' },
          { value: 'mine', label: 'My holds & requests' },
        ]
      : [
          { value: 'all', label: 'All statuses' },
          ...SLOT_STATUS_ORDER.filter((s) => (statusCounts[s] ?? 0) > 0).map((s) => ({
            value: s as StatusFilter,
            label: `${SLOT_STATUS_META[s].short} (${statusCounts[s]})`,
          })),
        ];

  const typesPresent = SLOT_TYPE_ORDER.filter((t) => slots.some((s) => s.slotType === t));

  return (
    <div data-tour="parking-board" className={cn('space-y-4', className)}>
      {filterable ? (
        <div className="flex flex-col gap-2.5 rounded-lg border border-ink/8 bg-white p-3 shadow-card sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-300" aria-hidden />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search parking number…"
              aria-label="Search parking number"
              className="h-10 w-full rounded-md border border-ink/10 bg-paper/50 pl-9 pr-3 text-sm text-ink placeholder:text-ink-300 focus:border-brand-500 focus:bg-white focus:outline-none focus:ring-4 focus:ring-brand-500/10"
            />
          </div>
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="hidden h-4 w-4 shrink-0 text-ink-300 sm:block" aria-hidden />
            <select
              value={typeFilter}
              onChange={(e) => setTypeFilter(e.target.value as SlotType | 'all')}
              aria-label="Filter by slot type"
              className="field-select h-10 flex-1 text-[13px] sm:w-[168px] sm:flex-none"
            >
              <option value="all">All slot types</option>
              {typesPresent.map((type) => (
                <option key={type} value={type}>
                  {SLOT_TYPE_META[type].label}
                </option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
              aria-label="Filter by status"
              className="field-select h-10 flex-1 text-[13px] sm:w-[178px] sm:flex-none"
            >
              {statusOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[12px] font-semibold text-ink-400">
          {visible.length} {visible.length === 1 ? 'bay' : 'bays'} shown · live from Firestore
        </p>
        <div className="inline-flex rounded-md border border-ink/10 bg-white p-0.5" role="group" aria-label="Parking board view">
          <button
            type="button"
            onClick={() => setView('board')}
            aria-pressed={view === 'board'}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12px] font-semibold transition',
              view === 'board' ? 'bg-brand-50 text-brand-900' : 'text-ink-400 hover:text-ink',
            )}
          >
            <LayoutGrid className="h-3.5 w-3.5" /> Board
          </button>
          <button
            type="button"
            onClick={() => setView('3d')}
            aria-pressed={view === '3d'}
            className={cn(
              'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12px] font-semibold transition',
              view === '3d' ? 'bg-brand-50 text-brand-900' : 'text-ink-400 hover:text-ink',
            )}
          >
            <Box className="h-3.5 w-3.5" /> 3D view
          </button>
        </div>
      </div>

      {view === '3d' ? (
        <Parking3DView
          slots={visible}
          allSlots={slots}
          mode={mode}
          currentUserId={currentUserId}
          selectedSlotId={selectedSlotId}
          onSelect={onSelect}
        />
      ) : visible.length === 0 ? (
        <div className="card px-6 py-12 text-center">
          <p className="text-sm font-semibold text-ink">No parking matches these filters</p>
          <p className="mt-1 text-sm text-ink-400">Try clearing the search or choosing a different status.</p>
          <button
            type="button"
            className="mt-4 text-sm font-semibold text-brand-700 underline-offset-4 hover:underline"
            onClick={() => {
              setSearch('');
              setTypeFilter('all');
              setStatusFilter('all');
            }}
          >
            Reset filters
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {zones.map(({ zone, items, maxCol, available }) => (
            <section key={zone} className="overflow-hidden rounded-lg border border-ink/8 bg-white shadow-card">
              <header className="flex flex-wrap items-center justify-between gap-2 border-b border-ink/8 px-4 py-3 sm:px-5">
                <div className="flex items-center gap-2">
                  <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-paper text-ink-500">
                    <MapPin className="h-3.5 w-3.5" aria-hidden />
                  </span>
                  <h3 className="text-sm font-bold text-ink">{zone}</h3>
                  <span className="rounded-md bg-paper px-2 py-0.5 font-mono text-[11px] font-semibold text-ink-400">
                    {items.length} {items.length === 1 ? 'bay' : 'bays'}
                  </span>
                </div>
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-400">
                  <span className="h-2 w-2 rounded-sm bg-leaf-500" aria-hidden />
                  {available} available
                </span>
              </header>
              <div className="scroll-thin overflow-x-auto p-3 sm:p-4" role="region" tabIndex={0} aria-label={`${zone} parking layout, scrollable`}>
                <div
                  className="grid min-w-max gap-2.5 rounded-md bg-paper/70 p-3"
                  style={{ gridTemplateColumns: `repeat(${Math.min(maxCol, 14)}, minmax(88px, 1fr))` }}
                  role="list"
                  aria-label={`${zone} parking layout`}
                >
                  {items.map((slot) => (
                    <div key={slot.id} role="listitem" style={{ gridColumn: slot.col, gridRow: slot.row }}>
                      <SlotTile
                        slot={slot}
                        now={now}
                        mode={mode}
                        currentUserId={currentUserId}
                        selected={selectedSlotId === slot.id}
                        onSelect={onSelect}
                      />
                    </div>
                  ))}
                </div>
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
