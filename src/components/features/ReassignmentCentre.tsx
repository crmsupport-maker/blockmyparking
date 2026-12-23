import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeftRight,
  Building2,
  CarFront,
  CheckCircle2,
  ClipboardCheck,
  Search,
  Shuffle,
  TriangleAlert,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Alert, EmptyState, ListSkeleton, PageHeader } from '@/components/ui/primitives';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/controls';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { useAllBookings } from '@/hooks/useBookings';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { useAllSlots } from '@/hooks/useSlots';
import { api } from '@/lib/api';
import { ALLOCATED_BOOKING_STATUSES } from '@/lib/constants';
import {
  planReassignment,
  planSwap,
  summarisePlan,
  type PlanAllocation,
  type PlanResult,
  type PlanSlot,
} from '@/lib/reassignmentPlan';
import { computeWindow, searchDebounceMs } from '@/lib/virtualList';
import { cn, getErrorMessage } from '@/lib/utils';
import { BulkReassignPanel } from './BulkReassignPanel';
import type { BookingDoc, SlotDoc } from '@/types';

/**
 * Reassignment & swap centre.
 *
 * A single move reuses the existing `reassignBooking` callable. A two-way swap
 * is planned client-side with the same pure planner the backend tests use and
 * executed atomically by `swapBookingSlots`. The planner never mutates data:
 * every conflict is shown before anything is applied.
 */

function toPlanSlot(slot: SlotDoc): PlanSlot {
  return {
    id: slot.id,
    parkingNumber: slot.parkingNumber,
    projectId: slot.projectId,
    blockId: slot.blockId,
    basementId: slot.basementId,
    isActive: slot.isActive,
    status: slot.status,
    allocatedTo: slot.allocatedTo,
    activeBookingId: slot.activeBookingId,
    pendingUserId: slot.pendingUserId,
    lockedBy: slot.lockedBy,
  };
}

function toPlanAllocation(booking: BookingDoc): PlanAllocation {
  return {
    id: booking.id,
    bookingId: booking.id,
    userId: booking.userId,
    slotId: booking.slotId,
    parkingNumber: booking.parkingNumber,
    status: 'active',
  };
}

function PlanPreview({ plan }: { plan: PlanResult | null }) {
  if (!plan) {
    return <p className="text-[12px] text-ink-400">Choose a target bay to validate the move.</p>;
  }
  const summary = summarisePlan(plan);
  return (
    <div className="space-y-2">
      <p className={cn('text-[12.5px] font-semibold', plan.ok ? 'text-leaf-800' : 'text-sun-800')}>{summary.summary}</p>
      {plan.issues.length > 0 ? (
        <ul className="space-y-1">
          {plan.issues.map((issue, index) => (
            <li key={`${issue.code}-${index}`} className="flex items-start gap-1.5 text-[12px] leading-relaxed text-red-700">
              <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden /> {issue.message}
            </li>
          ))}
        </ul>
      ) : (
        <ul className="space-y-1">
          {plan.moves.map((move) => (
            <li key={move.allocationId} className="flex items-center gap-1.5 text-[12px] text-ink-500">
              <CheckCircle2 className="h-3.5 w-3.5 text-leaf-600" aria-hidden />
              <span className="font-mono font-semibold text-ink-700">{move.fromParkingNumber}</span>
              <ArrowLeftRight className="h-3 w-3 text-ink-300" aria-hidden />
              <span className="font-mono font-semibold text-ink-700">{move.toParkingNumber}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function VirtualBayList({
  items,
  value,
  onSelect,
}: {
  items: SlotDoc[];
  value: string | null;
  onSelect: (slotId: string) => void;
}) {
  const ROW = 46;
  const HEIGHT = 264;
  const [scrollTop, setScrollTop] = useState(0);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const win = computeWindow({ itemCount: items.length, rowHeight: ROW, viewportHeight: HEIGHT, scrollTop, overscan: 6 });

  // A new result set starts at the top, both visually and in the window maths.
  useEffect(() => {
    if (containerRef.current) containerRef.current.scrollTop = 0;
    setScrollTop(0);
  }, [items]);

  return (
    <div
      ref={containerRef}
      role="listbox"
      aria-label="Available replacement bays"
      tabIndex={0}
      onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
      className="scroll-thin overflow-y-auto rounded-md border border-ink/10 bg-white"
      style={{ height: HEIGHT }}
    >
      <div style={{ height: win.totalHeight, position: 'relative' }}>
        <div style={{ transform: `translateY(${win.offsetTop}px)` }}>
          {items.slice(win.start, win.end).map((slot) => {
            const selected = slot.id === value;
            return (
              <button
                key={slot.id}
                type="button"
                role="option"
                aria-selected={selected}
                onClick={() => onSelect(slot.id)}
                style={{ height: ROW }}
                className={cn(
                  'flex w-full items-center gap-3 border-b border-ink/5 px-3 text-left transition last:border-0',
                  selected ? 'bg-brand-50' : 'hover:bg-paper',
                )}
              >
                <span className="font-mono text-[12.5px] font-bold text-ink">{slot.parkingNumber}</span>
                <span className="min-w-0 flex-1 truncate text-[11.5px] text-ink-400">
                  {slot.floorOrZone || 'Zone A'} {slot.dimensions ? `· ${slot.dimensions}` : ''}
                </span>
                <span className="rounded border border-leaf-200 bg-leaf-50 px-1.5 py-0.5 text-[10px] font-bold uppercase leading-none text-leaf-800">
                  Free
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function AllocationRow({
  booking,
  selected,
  onSelect,
}: {
  booking: BookingDoc;
  selected: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className={cn(
        'w-full border-b border-ink/5 px-4 py-3 text-left transition last:border-0',
        selected ? 'bg-brand-50' : 'hover:bg-paper/60',
      )}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[12.5px] font-bold text-ink">{booking.parkingNumber}</span>
        <span className="rounded border border-ink/10 bg-white px-1.5 py-0.5 text-[10px] font-bold uppercase leading-none text-ink-500">
          {booking.status}
        </span>
      </div>
      <p className="mt-0.5 truncate text-[12px] font-medium text-ink-600">{booking.customerName}</p>
      <p className="truncate text-[11px] text-ink-400">
        {booking.projectName} · {booking.blockName} · Flat {booking.flatNumber}
      </p>
    </button>
  );
}

export function ReassignmentCentre() {
  const { hasPerm } = useAuth();
  const toast = useToast();
  const canReassign = hasPerm('bookings.reassign');
  const { bookings, loading: bookingsLoading, error: bookingsError } = useAllBookings(true);
  const { slots, loading: slotsLoading, error: slotsError } = useAllSlots(canReassign);

  const [tab, setTab] = useState<'move' | 'swap' | 'bulk'>('move');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebouncedValue(search, searchDebounceMs(search));
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [targetSlotId, setTargetSlotId] = useState<string | null>(null);
  const [targetSearch, setTargetSearch] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<'move' | 'swap' | null>(null);
  const [result, setResult] = useState<{ tone: 'success' | 'warning'; title: string; message: string } | null>(null);

  const [swapAId, setSwapAId] = useState('');
  const [swapBId, setSwapBId] = useState('');

  const allocations = useMemo(
    () => bookings.filter((booking) => ALLOCATED_BOOKING_STATUSES.includes(booking.status)),
    [bookings],
  );

  const filteredAllocations = useMemo(() => {
    const needle = debouncedSearch.trim().toLowerCase();
    if (!needle) return allocations;
    return allocations.filter((booking) =>
      `${booking.parkingNumber} ${booking.customerName} ${booking.customerCode ?? ''} ${booking.bookingRef} ${booking.blockName} ${booking.flatNumber}`
        .toLowerCase()
        .includes(needle),
    );
  }, [allocations, debouncedSearch]);

  const selected = selectedId ? (allocations.find((booking) => booking.id === selectedId) ?? null) : null;
  const swapA = swapAId ? (allocations.find((booking) => booking.id === swapAId) ?? null) : null;
  const swapB = swapBId ? (allocations.find((booking) => booking.id === swapBId) ?? null) : null;

  useEffect(() => {
    setTargetSlotId(null);
    setTargetSearch('');
    setNote('');
    setResult(null);
  }, [selectedId]);

  useEffect(() => {
    setResult(null);
  }, [swapAId, swapBId]);

  const planSlots = useMemo(() => slots.map(toPlanSlot), [slots]);

  const eligibleTargets = useMemo(() => {
    if (!selected) return [];
    const needle = targetSearch.trim().toLowerCase();
    return slots
      .filter((slot) => {
        if (!slot.isActive || slot.id === selected.slotId) return false;
        if (slot.projectId !== selected.projectId || slot.blockId !== selected.blockId) return false;
        if (slot.status !== 'available' || slot.allocatedTo || slot.activeBookingId || slot.lockedBy || slot.pendingUserId) return false;
        if (needle && !`${slot.parkingNumber} ${slot.floorOrZone} ${slot.basementId}`.toLowerCase().includes(needle)) return false;
        return true;
      })
      .sort((a, b) => a.parkingNumber.localeCompare(b.parkingNumber, undefined, { numeric: true }));
  }, [slots, selected, targetSearch]);

  const movePlan = useMemo<PlanResult | null>(() => {
    if (!selected || !targetSlotId) return null;
    return planReassignment({
      allocations: [toPlanAllocation(selected)],
      slots: planSlots,
      targets: { [selected.id]: targetSlotId },
      projectId: selected.projectId,
      blockId: selected.blockId,
    });
  }, [selected, targetSlotId, planSlots]);

  const swapPlan = useMemo<PlanResult | null>(() => {
    if (!swapA || !swapB || swapA.id === swapB.id) return null;
    return planSwap(toPlanAllocation(swapA), toPlanAllocation(swapB), planSlots, {
      projectId: swapA.projectId,
      blockId: swapA.blockId,
    });
  }, [swapA, swapB, planSlots]);

  const applyMove = async () => {
    if (!selected || !targetSlotId) return;
    setBusy('move');
    setResult(null);
    try {
      const res = await api.reassignBooking({ bookingId: selected.id, newSlotId: targetSlotId, note: note.trim() || undefined });
      if (res.warning) {
        toast.info('Bay moved — letter pending', res.warning);
        setResult({ tone: 'warning', title: 'Bay reassigned', message: res.warning });
      } else {
        toast.success('Parking reassigned', res.message);
        setResult({ tone: 'success', title: 'Parking reassigned', message: `${res.message}${res.allocationRef ? ` Allocation ${res.allocationRef}.` : ''}` });
      }
      setTargetSlotId(null);
      setNote('');
    } catch (err) {
      const message = getErrorMessage(err, 'Could not reassign this parking bay.');
      toast.error('Reassignment failed', message);
      setResult({ tone: 'warning', title: 'Reassignment not applied', message });
    } finally {
      setBusy(null);
    }
  };

  const applySwap = async () => {
    if (!swapA || !swapB) return;
    setBusy('swap');
    setResult(null);
    try {
      const res = await api.swapBookingSlots({ bookingAId: swapA.id, bookingBId: swapB.id, note: note.trim() || undefined });
      const tone = res.warnings.length > 0 ? 'warning' : 'success';
      if (tone === 'warning') {
        toast.info('Bays swapped — letters pending', res.warnings.join(' '));
      } else {
        toast.success('Parking swapped', res.message);
      }
      setResult({ tone, title: `Swapped ${res.parkingANumber} ⇄ ${res.parkingBNumber}`, message: [res.message, ...res.warnings].join(' ') });
      setNote('');
    } catch (err) {
      const message = getErrorMessage(err, 'Could not swap these parking bays.');
      toast.error('Swap failed', message);
      setResult({ tone: 'warning', title: 'Swap not applied', message });
    } finally {
      setBusy(null);
    }
  };

  if (!canReassign) {
    return (
      <div className="space-y-6">
        <PageHeader eyebrow="Admin console" title="Reassignment & swap centre" description="Move or exchange allotted parking bays between residents." />
        <Alert tone="warning" title="You do not have permission to reassign parking">
          This centre needs the booking-requests reassign permission. Ask a Developer to grant it in the Permission Management Centre.
        </Alert>
      </div>
    );
  }

  const error = bookingsError ?? slotsError;
  const loading = bookingsLoading || slotsLoading;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Admin console"
        title="Reassignment & swap centre"
        description="Move a resident to another free bay, or exchange two residents' bays in one atomic swap. Letters are regenerated automatically after every change."
      />

      {error ? (
        <Alert tone="error" title="Could not load the parking data">
          {error}
        </Alert>
      ) : null}

      {result ? (
        <Alert tone={result.tone === 'success' ? 'success' : 'warning'} title={result.title}>
          {result.message}
        </Alert>
      ) : null}

      {loading ? (
        <ListSkeleton rows={5} />
      ) : allocations.length === 0 ? (
        <EmptyState
          icon={<CarFront className="h-5.5 w-5.5" />}
          title="No active allotments yet"
          description="Once a booking is approved and allotted, it appears here for reassignment or swapping."
        />
      ) : (
        <Tabs value={tab} onValueChange={(value) => setTab(value as 'move' | 'swap' | 'bulk')} className="space-y-5">
          <TabsList>
            <TabsTrigger value="move" className="gap-1.5">
              <Shuffle className="h-4 w-4" aria-hidden /> Move a resident
            </TabsTrigger>
            <TabsTrigger value="swap" className="gap-1.5">
              <ArrowLeftRight className="h-4 w-4" aria-hidden /> Swap two bays
            </TabsTrigger>
            <TabsTrigger value="bulk" className="gap-1.5">
              <ClipboardCheck className="h-4 w-4" aria-hidden /> Bulk plan
            </TabsTrigger>
          </TabsList>

          <TabsContent value="move">
            <div className="grid gap-5 lg:grid-cols-[0.85fr_1.15fr]">
              <section className="card overflow-hidden">
                <header className="border-b border-ink/8 bg-paper/35 px-4 py-3">
                  <h2 className="text-[13px] font-bold uppercase tracking-[0.08em] text-ink-400">Allotted residents</h2>
                  <div className="relative mt-2">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-300" aria-hidden />
                    <input
                      value={search}
                      onChange={(event) => setSearch(event.target.value)}
                      placeholder="Search bay, resident, flat…"
                      aria-label="Search allotted residents"
                      className="field-input h-9 pl-8 text-[12.5px]"
                    />
                  </div>
                </header>
                <div className="scroll-thin max-h-[420px] overflow-y-auto">
                  {filteredAllocations.length === 0 ? (
                    <p className="px-4 py-6 text-center text-[12.5px] text-ink-400">No allotments match your search.</p>
                  ) : (
                    filteredAllocations.map((booking) => (
                      <AllocationRow key={booking.id} booking={booking} selected={booking.id === selectedId} onSelect={() => setSelectedId(booking.id)} />
                    ))
                  )}
                </div>
              </section>

              <section className="card p-5">
                {!selected ? (
                  <div className="flex h-full flex-col items-center justify-center py-10 text-center">
                    <Shuffle className="h-7 w-7 text-ink-300" aria-hidden />
                    <p className="mt-3 text-[13.5px] font-semibold text-ink">Select a resident to move</p>
                    <p className="mt-1 max-w-xs text-[12px] leading-relaxed text-ink-400">
                      Their current bay is released and the replacement bay is allotted in the same block, with a fresh letter.
                    </p>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <p className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-ink-300">Moving</p>
                        <p className="font-display text-[19px] font-extrabold tracking-tight text-ink">
                          {selected.customerName} <span className="font-mono text-[14px] text-ink-400">· {selected.parkingNumber}</span>
                        </p>
                      </div>
                      <span className="inline-flex items-center gap-1.5 rounded-md border border-ink/10 bg-paper px-2.5 py-1 text-[11px] font-semibold text-ink-500">
                        <Building2 className="h-3 w-3" aria-hidden /> {selected.blockName}
                      </span>
                    </div>

                    <div>
                      <label htmlFor="target-bay-search" className="field-label">
                        Replacement bay
                      </label>
                      <div className="relative">
                        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-300" aria-hidden />
                        <input
                          id="target-bay-search"
                          value={targetSearch}
                          onChange={(event) => setTargetSearch(event.target.value)}
                          placeholder="Filter free bays…"
                          className="field-input h-9 pl-8 text-[12.5px]"
                        />
                      </div>
                      <div className="mt-2">
                        {eligibleTargets.length === 0 ? (
                          <p className="rounded-md border border-ink/8 bg-paper/50 px-3 py-4 text-[12px] text-ink-400">
                            No free active bays are available in this block right now.
                          </p>
                        ) : (
                          <VirtualBayList items={eligibleTargets} value={targetSlotId} onSelect={setTargetSlotId} />
                        )}
                      </div>
                      <p className="mt-1.5 text-[11px] text-ink-400">
                        {eligibleTargets.length} free bay{eligibleTargets.length === 1 ? '' : 's'} · only bays in the resident’s block can be assigned
                      </p>
                    </div>

                    <div className="rounded-md border border-ink/8 bg-paper/40 px-3.5 py-3">
                      <PlanPreview plan={movePlan} />
                    </div>

                    <div>
                      <label htmlFor="move-note" className="field-label">
                        Note <span className="font-normal text-ink-300">(optional, shared with the resident)</span>
                      </label>
                      <input
                        id="move-note"
                        value={note}
                        onChange={(event) => setNote(event.target.value)}
                        maxLength={300}
                        className="field-input"
                        placeholder="e.g. Bay damaged by water leak"
                        disabled={busy !== null}
                      />
                    </div>

                    <div className="flex items-center justify-end gap-2">
                      <Button variant="outline" onClick={() => setSelectedId(null)} disabled={busy !== null}>
                        Clear
                      </Button>
                      <Button
                        onClick={() => void applyMove()}
                        loading={busy === 'move'}
                        disabled={busy !== null || !movePlan?.ok}
                        leftIcon={<Shuffle className="h-4 w-4" />}
                      >
                        Apply move &amp; reissue letter
                      </Button>
                    </div>
                  </div>
                )}
              </section>
            </div>
          </TabsContent>

          <TabsContent value="swap">
            <section className="card p-5 sm:p-6">
              <div className="flex items-start gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-brand-50 text-brand-700">
                  <ArrowLeftRight className="h-4.5 w-4.5" aria-hidden />
                </span>
                <div>
                  <h2 className="font-display text-[17px] font-bold tracking-tight text-ink">Exchange two allotted bays</h2>
                  <p className="mt-0.5 max-w-2xl text-[12.5px] leading-relaxed text-ink-400">
                    Both residents must be in the same project and block. The swap is committed atomically, then both allotment letters are
                    regenerated as new versions.
                  </p>
                </div>
              </div>

              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="swap-a" className="field-label">
                    First resident
                  </label>
                  <select id="swap-a" value={swapAId} onChange={(event) => setSwapAId(event.target.value)} className="field-select" disabled={busy !== null}>
                    <option value="">Choose an allotment…</option>
                    {allocations.map((booking) => (
                      <option key={booking.id} value={booking.id} disabled={booking.id === swapBId}>
                        {booking.parkingNumber} · {booking.customerName} · {booking.blockName}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="swap-b" className="field-label">
                    Second resident
                  </label>
                  <select id="swap-b" value={swapBId} onChange={(event) => setSwapBId(event.target.value)} className="field-select" disabled={busy !== null}>
                    <option value="">Choose an allotment…</option>
                    {allocations.map((booking) => (
                      <option key={booking.id} value={booking.id} disabled={booking.id === swapAId}>
                        {booking.parkingNumber} · {booking.customerName} · {booking.blockName}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="mt-4 rounded-md border border-ink/8 bg-paper/40 px-3.5 py-3">
                <PlanPreview plan={swapPlan} />
              </div>

              <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
                <div>
                  <label htmlFor="swap-note" className="field-label">
                    Note <span className="font-normal text-ink-300">(optional, shared with both residents)</span>
                  </label>
                  <input
                    id="swap-note"
                    value={note}
                    onChange={(event) => setNote(event.target.value)}
                    maxLength={300}
                    className="field-input"
                    placeholder="e.g. Requested exchange between neighbours"
                    disabled={busy !== null}
                  />
                </div>
                <Button
                  onClick={() => void applySwap()}
                  loading={busy === 'swap'}
                  disabled={busy !== null || !swapPlan?.ok}
                  leftIcon={<ArrowLeftRight className="h-4 w-4" />}
                >
                  Swap bays &amp; reissue letters
                </Button>
              </div>
            </section>
          </TabsContent>

          <TabsContent value="bulk">
            <BulkReassignPanel allocations={allocations} slots={slots} />
          </TabsContent>
        </Tabs>
      )}
    </div>
  );
}
