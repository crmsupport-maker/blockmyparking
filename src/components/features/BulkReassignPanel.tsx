import { useMemo, useState } from 'react';
import { ArrowRight, CheckCircle2, ClipboardCheck, RefreshCw, Search, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog } from '@/components/ui/Dialog';
import { Alert, Spinner } from '@/components/ui/primitives';
import { useToast } from '@/context/ToastContext';
import { api } from '@/lib/api';
import { planReassignment, summarisePlan, type PlanAllocation, type PlanSlot } from '@/lib/reassignmentPlan';
import { cn, getErrorMessage } from '@/lib/utils';
import type { BookingDoc, BulkReassignResult, SlotDoc } from '@/types';

/**
 * Bulk reassignment planner: select several allotments, choose a target bay
 * for each (free bays or another selected resident's current bay), preview the
 * same plan the backend re-runs transactionally, then apply with retry.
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
  return { id: booking.id, bookingId: booking.id, userId: booking.userId, slotId: booking.slotId, parkingNumber: booking.parkingNumber, status: 'active' };
}

export function BulkReassignPanel({ allocations, slots }: { allocations: BookingDoc[]; slots: SlotDoc[] }) {
  const toast = useToast();
  const [selected, setSelected] = useState<Record<string, boolean>>({});
  const [targets, setTargets] = useState<Record<string, string>>({});
  const [note, setNote] = useState('');
  const [search, setSearch] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<BulkReassignResult | null>(null);

  const selectedBookings = useMemo(() => allocations.filter((booking) => selected[booking.id]), [allocations, selected]);
  const planSlots = useMemo(() => slots.map(toPlanSlot), [slots]);
  const scope = selectedBookings[0] ? { projectId: selectedBookings[0].projectId, blockId: selectedBookings[0].blockId } : null;

  const plan = useMemo(() => {
    if (!scope || selectedBookings.length === 0) return null;
    const withTargets = selectedBookings.filter((booking) => targets[booking.id]);
    if (withTargets.length === 0) return null;
    return planReassignment({
      allocations: selectedBookings.map(toPlanAllocation),
      slots: planSlots,
      targets: Object.fromEntries(withTargets.map((booking) => [booking.id, targets[booking.id]])),
      projectId: scope.projectId,
      blockId: scope.blockId,
    });
  }, [scope, selectedBookings, targets, planSlots]);

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return allocations;
    return allocations.filter((booking) =>
      `${booking.parkingNumber} ${booking.customerName} ${booking.bookingRef} ${booking.blockName} ${booking.flatNumber}`.toLowerCase().includes(needle),
    );
  }, [allocations, search]);

  const targetOptions = (booking: BookingDoc): SlotDoc[] => {
    const otherSources = new Set(selectedBookings.filter((other) => other.id !== booking.id).map((other) => other.slotId));
    return slots
      .filter((slot) => {
        if (!slot.isActive || slot.projectId !== booking.projectId || slot.blockId !== booking.blockId) return false;
        if (slot.id === booking.slotId) return false;
        if (otherSources.has(slot.id)) return true;
        return slot.status === 'available' && !slot.allocatedTo && !slot.activeBookingId && !slot.lockedBy && !slot.pendingUserId;
      })
      .sort((a, b) => a.parkingNumber.localeCompare(b.parkingNumber, undefined, { numeric: true }));
  };

  const toggle = (bookingId: string) => {
    setSelected((prev) => {
      const next = { ...prev, [bookingId]: !prev[bookingId] };
      if (!next[bookingId]) {
        setTargets((current) => {
          const copy = { ...current };
          delete copy[bookingId];
          return copy;
        });
      }
      return next;
    });
    setResult(null);
    setError(null);
  };

  const apply = async () => {
    if (!scope || !plan?.ok) return;
    setApplying(true);
    setError(null);
    setResult(null);
    try {
      const response = await api.bulkReassignParking({
        projectId: scope.projectId,
        blockId: scope.blockId,
        moves: selectedBookings.filter((booking) => targets[booking.id]).map((booking) => ({ bookingId: booking.id, toSlotId: targets[booking.id] })),
        note: note.trim() || undefined,
      });
      setResult(response);
      setSelected({});
      setTargets({});
      setNote('');
      setConfirmOpen(false);
      if (response.warnings.length > 0) toast.info('Parking moved', response.message);
      else toast.success('Bulk reassignment complete', response.message);
    } catch (err) {
      const message = getErrorMessage(err, 'Could not apply this plan.');
      setError(message);
      setConfirmOpen(false);
      toast.error('Bulk reassignment failed', message);
    } finally {
      setApplying(false);
    }
  };

  const retryLetter = async (bookingId: string) => {
    try {
      await api.generateAllotmentLetter({ bookingId });
      toast.success('Letter regenerated', 'The revised allotment letter is ready.');
      setResult((prev) => (prev ? { ...prev, warnings: prev.warnings.filter((warning) => warning.bookingId !== bookingId) } : prev));
    } catch (err) {
      toast.error('Letter still not generated', getErrorMessage(err));
    }
  };

  const summary = plan ? summarisePlan(plan) : null;

  return (
    <section className="card overflow-hidden">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-ink/8 bg-paper/35 px-5 py-4">
        <div>
          <h2 className="flex items-center gap-2 font-display text-[17px] font-bold tracking-tight text-ink">
            <ClipboardCheck className="h-4 w-4 text-brand-600" aria-hidden /> Plan a batch
          </h2>
          <p className="mt-0.5 max-w-2xl text-[12px] leading-relaxed text-ink-400">
            Select residents and a replacement bay for each. Free bays and other selected residents’ bays are valid targets, so a batch
            can be a chain or a full swap. The server re-validates on fresh data before writing anything.
          </p>
        </div>
        <div className="relative w-full sm:w-[260px]">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-300" aria-hidden />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search resident, bay, ref…"
            aria-label="Search residents for the bulk plan"
            className="field-input h-9 pl-8 text-[12.5px]"
          />
        </div>
      </header>

      <div className="divide-y divide-ink/5">
        {visible.length === 0 ? (
          <p className="px-5 py-6 text-center text-[12.5px] text-ink-400">No allotments match your search.</p>
        ) : (
          visible.map((booking) => {
            const checked = Boolean(selected[booking.id]);
            const options = checked ? targetOptions(booking) : [];
            return (
              <div key={booking.id} className={cn('px-5 py-3 transition', checked && 'bg-brand-50/40')}>
                <div className="flex flex-wrap items-center gap-3">
                  <input
                    type="checkbox"
                    id={`bulk-${booking.id}`}
                    checked={checked}
                    onChange={() => toggle(booking.id)}
                    className="h-4 w-4 accent-brand-600"
                  />
                  <label htmlFor={`bulk-${booking.id}`} className="min-w-0 flex-1 cursor-pointer">
                    <span className="block truncate text-[13px] font-semibold text-ink">
                      {booking.customerName} <span className="font-mono text-[12px] text-ink-400">· {booking.parkingNumber}</span>
                    </span>
                    <span className="block truncate text-[11.5px] text-ink-400">
                      {booking.bookingRef} · {booking.blockName} · Flat {booking.flatNumber} · {booking.status}
                    </span>
                  </label>
                  {checked ? (
                    <select
                      value={targets[booking.id] ?? ''}
                      onChange={(event) => setTargets((prev) => ({ ...prev, [booking.id]: event.target.value }))}
                      className="field-select h-9 w-full text-[12.5px] sm:w-[220px]"
                      aria-label={`Replacement bay for ${booking.customerName}`}
                    >
                      <option value="">Choose target bay…</option>
                      {options.map((slot) => (
                        <option key={slot.id} value={slot.id}>
                          {slot.parkingNumber} · {slot.floorOrZone || 'Zone A'}
                          {selectedBookings.some((other) => other.id !== booking.id && other.slotId === slot.id) ? ' · selected resident’s bay' : ''}
                        </option>
                      ))}
                    </select>
                  ) : null}
                </div>
              </div>
            );
          })
        )}
      </div>

      <div className="space-y-3 border-t border-ink/8 bg-white px-5 py-4">
        <div>
          <label htmlFor="bulk-note" className="field-label">
            Note <span className="font-normal text-ink-300">(optional, shared with every resident in the batch)</span>
          </label>
          <input
            id="bulk-note"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            maxLength={300}
            className="field-input"
            placeholder="e.g. Basement renumbering"
            disabled={applying}
          />
        </div>

        <div className="rounded-md border border-ink/8 bg-paper/40 px-3.5 py-3">
          {selectedBookings.length === 0 ? (
            <p className="text-[12px] text-ink-400">Select at least one resident to build a plan.</p>
          ) : !plan ? (
            <p className="text-[12px] text-ink-400">Choose a target bay for each selected resident.</p>
          ) : (
            <div className="space-y-1.5">
              <p className={cn('text-[12.5px] font-semibold', plan.ok ? 'text-leaf-800' : 'text-sun-800')}>{summary?.summary}</p>
              {plan.moves.map((move) => (
                <p key={move.allocationId} className="flex items-center gap-1.5 text-[12px] text-ink-500">
                  <span className="font-mono font-semibold text-ink-700">{move.fromParkingNumber}</span>
                  <ArrowRight className="h-3 w-3 text-ink-300" aria-hidden />
                  <span className="font-mono font-semibold text-ink-700">{move.toParkingNumber}</span>
                </p>
              ))}
              {plan.issues.map((issue, index) => (
                <p key={`${issue.code}-${index}`} className="flex items-start gap-1.5 text-[12px] leading-relaxed text-red-700">
                  <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden /> {issue.message}
                </p>
              ))}
            </div>
          )}
        </div>

        {error ? (
          <Alert tone="error" title="Batch not applied">
            {error}
            <div className="mt-2">
              <Button size="sm" variant="outline" onClick={() => void apply()} loading={applying} leftIcon={<RefreshCw className="h-3.5 w-3.5" />}>
                Retry batch
              </Button>
            </div>
          </Alert>
        ) : null}

        {applying ? (
          <div role="status" aria-live="polite" className="flex items-center gap-2.5 rounded-md border border-sky-ink-200 bg-sky-ink-50 px-3.5 py-2.5 text-[12.5px] font-medium text-sky-ink-800">
            <Spinner className="h-4 w-4" />
            Applying {selectedBookings.length} move{selectedBookings.length === 1 ? '' : 's'} atomically, then regenerating letters…
          </div>
        ) : null}

        {result ? (
          <div className="rounded-md border border-leaf-200 bg-leaf-50/60 p-4" aria-live="polite">
            <p className="flex items-center gap-2 text-[13px] font-bold text-leaf-900">
              <CheckCircle2 className="h-4 w-4" aria-hidden /> {result.message}
            </p>
            <p className="mt-0.5 text-[11.5px] text-ink-400">
              Batch <span className="font-mono">{result.batchId}</span> · {result.moved} moved · {result.lettersRegenerated} letter
              {result.lettersRegenerated === 1 ? '' : 's'} regenerated
            </p>
            <ul className="mt-2 space-y-1">
              {result.moves.map((move) => (
                <li key={move.bookingId} className="flex flex-wrap items-center gap-2 text-[12px] text-ink-600">
                  <span className="font-semibold text-ink-700">{move.customerName}</span>
                  <span className="font-mono text-[11.5px] text-ink-400">{move.bookingRef}</span>
                  <span className="font-mono">{move.fromParkingNumber}</span>
                  <ArrowRight className="h-3 w-3 text-ink-300" aria-hidden />
                  <span className="font-mono">{move.toParkingNumber}</span>
                  {move.letterPending ? (
                    <span className="inline-flex items-center gap-1 rounded border border-sun-200 bg-sun-50 px-1.5 py-0.5 text-[10.5px] font-semibold text-sun-800">
                      letter pending
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
            {result.warnings.length > 0 ? (
              <div className="mt-2.5 space-y-1.5">
                {result.warnings.map((warning) => (
                  <div key={warning.bookingId} className="flex flex-wrap items-center gap-2 text-[12px] text-sun-900">
                    <TriangleAlert className="h-3.5 w-3.5" aria-hidden /> {warning.message}
                    <Button size="sm" variant="outline" className="h-7" onClick={() => void retryLetter(warning.bookingId)} leftIcon={<RefreshCw className="h-3 w-3" />}>
                      Retry letter
                    </Button>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        <div className="flex items-center justify-end gap-2">
          <Button
            variant="outline"
            onClick={() => {
              setSelected({});
              setTargets({});
              setError(null);
            }}
            disabled={applying || selectedBookings.length === 0}
          >
            Clear selection
          </Button>
          <Button onClick={() => setConfirmOpen(true)} disabled={applying || !plan?.ok} leftIcon={<ClipboardCheck className="h-4 w-4" />}>
            Review &amp; apply
          </Button>
        </div>
      </div>

      <ConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={`Apply ${plan?.moves.length ?? 0} parking move${(plan?.moves.length ?? 0) === 1 ? '' : 's'}?`}
        description="The batch is applied atomically. Each resident is notified and both their letter and QR verification are superseded before the new letter is generated."
        confirmLabel="Apply batch"
        loading={applying}
        onConfirm={() => void apply()}
      >
        <ul className="space-y-1 text-[12.5px] text-ink-600">
          {(plan?.moves ?? []).map((move) => (
            <li key={move.allocationId} className="flex items-center gap-1.5">
              <span className="font-mono">{move.fromParkingNumber}</span>
              <ArrowRight className="h-3 w-3 text-ink-300" aria-hidden />
              <span className="font-mono">{move.toParkingNumber}</span>
            </li>
          ))}
        </ul>
      </ConfirmDialog>
    </section>
  );
}
