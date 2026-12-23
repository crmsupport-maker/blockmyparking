import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  Ban,
  CheckCircle2,
  ClipboardList,
  Clock,
  Download,
  Eye,
  FileCheck2,
  FileText,
  History,
  ListOrdered,
  MapPin,
  MessageSquarePlus,
  RefreshCw,
  Search,
  ShieldX,
  Shuffle,
  TimerOff,
  XCircle,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Dialog';
import { Alert, EmptyState, ListSkeleton, PageHeader } from '@/components/ui/primitives';
import { Pagination } from '@/components/ui/Pagination';
import { BookingStatusPill, SlotTypePill } from '@/components/StatusPills';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { useAllBookings } from '@/hooks/useBookings';
import { useSettings } from '@/hooks/useAdminData';
import { useAllSlots } from '@/hooks/useSlots';
import { api } from '@/lib/api';
import { ACTIVE_BOOKING_STATUSES, BOOKING_STATUS_META, SLOT_STATUS_META, SLOT_TYPE_META } from '@/lib/constants';
import { downloadDocumentFile } from '@/lib/documents';
import { cn, formatDateTime, getErrorMessage, tsToMillis } from '@/lib/utils';
import type { BookingDoc } from '@/types';

type QueueFilter = 'all' | 'pending' | 'allocated' | 'closed';
type ActionKind = 'approve' | 'reject' | 'cancel' | 'revoke' | 'reassign' | 'note' | 'letter';

const ALLOCATED_STATUSES = ['approved', 'allocated', 'occupied'];
const CLOSED_STATUSES = ['rejected', 'expired', 'cancelled'];

export function BookingQueuePage({
  eyebrow,
  title,
  description,
}: {
  eyebrow: string;
  title: string;
  description: string;
}) {
  const { role, hasPerm } = useAuth();
  const { settings } = useSettings(true);
  const { bookings, loading, error } = useAllBookings(true);
  const canReassignRole = hasPerm('bookings.reassign');
  const { slots } = useAllSlots(canReassignRole);
  const toast = useToast();

  const [filter, setFilter] = useState<QueueFilter>('pending');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [action, setAction] = useState<ActionKind | null>(null);
  const [actionText, setActionText] = useState('');
  const [newSlotId, setNewSlotId] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [priority, setPriority] = useState(0);
  const [priorityReason, setPriorityReason] = useState('');
  const [priorityBusy, setPriorityBusy] = useState(false);
  const [priorityError, setPriorityError] = useState<string | null>(null);
  const [searchParams, setSearchParams] = useSearchParams();
  const deepLinkOpened = useRef<string | null>(null);

  const canReview = hasPerm('bookings.review') && (role !== 'editor' || settings.permissions.editorCanReviewBookings);
  const canDecide = hasPerm('bookings.decide');
  const canReassign = hasPerm('bookings.reassign');
  const canRevoke = hasPerm('allocations.revoke');
  const canLetter = hasPerm('documents.generate');
  const canManageQueue = hasPerm('booking_requests.manage');
  const canDoAnything = canReview || canDecide || canReassign || canRevoke || canLetter;

  const selected = selectedId ? (bookings.find((b) => b.id === selectedId) ?? null) : null;

  // Keep the priority editor in sync with the selected request (live doc).
  useEffect(() => {
    if (!selected) return;
    setPriority(selected.queuePriority ?? 0);
    setPriorityReason('');
    setPriorityError(null);
  }, [selected?.id, selected?.queuePriority]); // eslint-disable-line react-hooks/exhaustive-deps



  const counts = useMemo(
    () => ({
      all: bookings.length,
      pending: bookings.filter((b) => ACTIVE_BOOKING_STATUSES.includes(b.status)).length,
      allocated: bookings.filter((b) => ALLOCATED_STATUSES.includes(b.status)).length,
      closed: bookings.filter((b) => CLOSED_STATUSES.includes(b.status)).length,
    }),
    [bookings],
  );

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return bookings.filter((b) => {
      if (filter === 'pending' && !ACTIVE_BOOKING_STATUSES.includes(b.status)) return false;
      if (filter === 'allocated' && !ALLOCATED_STATUSES.includes(b.status)) return false;
      if (filter === 'closed' && !CLOSED_STATUSES.includes(b.status)) return false;
      if (needle) {
        const hay = `${b.bookingRef} ${b.customerName} ${b.customerEmail} ${b.customerCode ?? ''} ${b.parkingNumber} ${b.projectName} ${b.blockName} ${b.basementName} ${b.flatNumber}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
  }, [bookings, filter, search]);

  useEffect(() => {
    setPage(1);
  }, [filter, search]);

  const BOOKING_PAGE_SIZE = 10;
  const totalPages = Math.max(1, Math.ceil(visible.length / BOOKING_PAGE_SIZE));
  const currentPage = Math.min(page, totalPages);
  const pagedBookings = visible.slice((currentPage - 1) * BOOKING_PAGE_SIZE, currentPage * BOOKING_PAGE_SIZE);

  const closeModal = () => {
    if (busy) return;
    setSelectedId(null);
    setAction(null);
    setActionText('');
    setNewSlotId('');
    setActionError(null);
  };

  const openBooking = (booking: BookingDoc) => {
    setSelectedId(booking.id);
    setAction(null);
    setActionText('');
    setNewSlotId('');
    setActionError(null);
  };

  // Deep link from the SLA dashboard: /admin/bookings?booking=<id>
  useEffect(() => {
    const target = searchParams.get('booking');
    if (!target || deepLinkOpened.current === target) return;
    const match = bookings.find((b) => b.id === target);
    if (!match) return;
    deepLinkOpened.current = target;
    openBooking(match);
    const next = new URLSearchParams(searchParams);
    next.delete('booking');
    setSearchParams(next, { replace: true });
  }, [bookings, searchParams, setSearchParams]); // eslint-disable-line react-hooks/exhaustive-deps

  const beginAction = (kind: ActionKind) => {
    setAction(kind);
    setActionText('');
    setNewSlotId('');
    setActionError(null);
  };

  const reassignOptions = useMemo(() => {
    if (!selected) return [];
    return slots
      .filter((slot) => {
        if (!slot.isActive || slot.id === selected.slotId) return false;
        if (slot.projectId !== selected.projectId || slot.blockId !== selected.blockId) return false;
        if (slot.status === 'available') return true;
        const isPending = ACTIVE_BOOKING_STATUSES.includes(selected.status);
        return Boolean(isPending && slot.status === 'locked' && slot.lockedBy === selected.userId);
      })
      .sort((a, b) => a.parkingNumber.localeCompare(b.parkingNumber, undefined, { numeric: true }));
  }, [slots, selected]);

  const runStartReview = async (booking: BookingDoc) => {
    setBusy('start');
    try {
      const res = await api.startBookingReview({ bookingId: booking.id });
      toast.success('Request picked up', res.message);
    } catch (err) {
      toast.error('Could not start review', getErrorMessage(err));
    } finally {
      setBusy(null);
    }
  };

  const confirmAction = async () => {
    if (!selected || !action) return;
    const text = actionText.trim();
    setActionError(null);

    if (action === 'reject' && text.length < 3) {
      setActionError('Please provide a rejection reason of at least 3 characters.');
      return;
    }
    if (action === 'revoke' && text.length < 3) {
      setActionError('Please provide a revocation reason of at least 3 characters.');
      return;
    }
    if (action === 'note' && text.length < 2) {
      setActionError('Please enter a note of at least 2 characters.');
      return;
    }
    if (action === 'reassign') {
      if (!newSlotId) {
        setActionError('Choose a replacement parking bay.');
        return;
      }
      if (selected.status === 'occupied' && text.length < 3) {
        setActionError('A note of at least 3 characters is required to reassign an occupied parking space.');
        return;
      }
    }

    setBusy(action);
    try {
      switch (action) {
        case 'approve': {
          const res = await api.approveBooking({ bookingId: selected.id, note: text || undefined });
          if (res.letterGenerated) {
            toast.success('Booking approved', `${res.message} Allocation ${res.allocationRef}.`);
          } else {
            toast.info('Booking approved — letter pending', res.warning ?? res.message);
          }
          break;
        }
        case 'reject': {
          const res = await api.rejectBooking({ bookingId: selected.id, reason: text });
          toast.success('Request rejected', res.message);
          break;
        }
        case 'cancel': {
          const res = await api.cancelBooking({ bookingId: selected.id, reason: text || undefined });
          toast.success('Request cancelled', res.message);
          break;
        }
        case 'revoke': {
          const res = await api.revokeAllocation({ bookingId: selected.id, reason: text });
          toast.success('Allocation revoked', res.message);
          break;
        }
        case 'reassign': {
          const res = await api.reassignBooking({ bookingId: selected.id, newSlotId, note: text || undefined });
          if (res.warning) {
            toast.info('Booking reassigned — letter pending', res.warning);
          } else {
            toast.success(
              'Parking reassigned',
              `${res.message}${res.allocationRef ? ` Allocation ${res.allocationRef}.` : ''}${res.documentRef ? ` Letter ${res.documentRef}.` : ''}`,
            );
          }
          break;
        }
        case 'note': {
          const res = await api.addReviewNote({ bookingId: selected.id, note: text });
          toast.success('Note added', res.message);
          break;
        }
        case 'letter': {
          const res = await api.generateAllotmentLetter({ bookingId: selected.id, note: text || undefined });
          toast.success('Allotment letter generated', `${res.docRef} · version ${res.version}`);
          break;
        }
      }
      setAction(null);
      setActionText('');
      setNewSlotId('');
    } catch (err) {
      setActionError(getErrorMessage(err, 'This action could not be completed. Please review the request details and try again.'));
    } finally {
      setBusy(null);
    }
  };

  const applyPriority = async () => {
    if (!selected) return;
    setPriorityBusy(true);
    setPriorityError(null);
    try {
      const res = await api.setBookingQueuePriority({
        bookingId: selected.id,
        priority,
        reason: priorityReason.trim() || undefined,
      });
      toast.success('Queue priority updated', res.message);
      setPriorityReason('');
    } catch (err) {
      setPriorityError(getErrorMessage(err, 'Could not update queue priority.'));
    } finally {
      setPriorityBusy(false);
    }
  };

  const isPendingSelected = selected ? ACTIVE_BOOKING_STATUSES.includes(selected.status) : false;
  const isAllocatedSelected = selected ? ALLOCATED_STATUSES.includes(selected.status) : false;

  return (
    <div className="space-y-6">
      <PageHeader eyebrow={eyebrow} title={title} description={description} />

      {role === 'editor' && !settings.permissions.editorCanReviewBookings ? (
        <Alert tone="warning" title="Booking review is disabled for Editors">
          The Developer has turned off Editor booking reviews. You can still view requests, but picking up, approving or annotating them is
          disabled.
        </Alert>
      ) : null}

      {error ? (
        <Alert tone="error" title="Could not load booking requests">
          {error}
        </Alert>
      ) : null}

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="no-scrollbar flex w-full items-center gap-1 overflow-x-auto rounded-md bg-ink/[0.05] p-1 lg:w-auto">
          {(
            [
              { key: 'pending', label: 'Needs attention' },
              { key: 'allocated', label: 'Allotted' },
              { key: 'closed', label: 'Closed' },
              { key: 'all', label: 'All requests' },
            ] as { key: QueueFilter; label: string }[]
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setFilter(tab.key)}
              className={cn(
                'inline-flex h-8.5 shrink-0 items-center gap-1.5 rounded-lg px-3.5 text-[13px] font-semibold transition',
                filter === tab.key ? 'bg-white text-ink shadow-sm' : 'text-ink-500 hover:text-ink',
              )}
            >
              {tab.label}
              <span className={cn('rounded-md px-1.5 py-0.5 text-[10.5px] font-bold leading-none', filter === tab.key ? 'bg-ink text-white' : 'bg-ink/8 text-ink-400')}>
                {counts[tab.key]}
              </span>
            </button>
          ))}
        </div>
        <div className="relative w-full lg:w-[320px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-300" aria-hidden />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search ref, resident, parking no…"
            aria-label="Search booking requests"
            className="h-10 w-full rounded-md border border-ink/10 bg-white pl-9 pr-3 text-[13px] text-ink placeholder:text-ink-300 focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-500/10"
          />
        </div>
      </div>

      {loading ? (
        <ListSkeleton rows={6} />
      ) : visible.length === 0 ? (
        <EmptyState
          icon={<ClipboardList className="h-5.5 w-5.5" />}
          title={bookings.length === 0 ? 'No booking requests yet' : 'No requests match this view'}
          description={
            bookings.length === 0
              ? 'When residents hold a bay and submit a request, it will appear here for review.'
              : 'Try another tab or clear the search.'
          }
          action={
            bookings.length > 0 ? (
              <Button
                variant="outline"
                onClick={() => {
                  setFilter('all');
                  setSearch('');
                }}
              >
                Show all requests
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="card overflow-hidden">
          <div className="scroll-thin overflow-x-auto">
            <table className="w-full min-w-[880px] border-collapse text-left">
              <thead className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-500">
                <tr className="border-b border-ink/8 bg-paper/50 text-[10.5px] font-bold uppercase tracking-[0.12em] text-ink-400">
                  <th className="px-4 py-3">Request</th>
                  <th className="px-4 py-3">Resident</th>
                  <th className="px-4 py-3">Parking</th>
                  <th className="px-4 py-3">Submitted / due</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pagedBookings.map((booking) => (
                  <tr key={booking.id} className="group align-middle transition hover:bg-slate-50/70">
                    <td className="px-4 py-3">
                      <p className="font-mono text-[12.5px] font-bold text-ink">{booking.bookingRef}</p>
                      {booking.allocationRef ? <p className="mt-0.5 font-mono text-[11px] text-leaf-700">{booking.allocationRef}</p> : null}
                      {booking.queuePriority ? (
                        <p className="mt-0.5 inline-flex items-center gap-1 rounded border border-brand-200 bg-brand-50 px-1.5 py-0.5 text-[10px] font-bold leading-none text-brand-700">
                          <ListOrdered className="h-2.5 w-2.5" aria-hidden /> Priority {booking.queuePriority}
                        </p>
                      ) : null}
                    </td>
                    <td className="px-4 py-3">
                      <p className="text-[13px] font-semibold text-ink">{booking.customerName}</p>
                      <p className="text-[11.5px] text-ink-400">
                        {booking.customerCode ? `${booking.customerCode} · ` : ''}Flat {booking.flatNumber}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-mono text-[12.5px] font-bold text-ink">{booking.parkingNumber}</p>
                      <p className="max-w-[190px] truncate text-[11.5px] text-ink-400" title={`${booking.projectName} · ${booking.blockName} · ${booking.basementName}`}>
                        {booking.blockName} · {booking.basementName}
                      </p>
                    </td>
                    <td className="px-4 py-3">
                      <p className="text-[12px] font-medium text-ink-600">{formatDateTime(booking.submittedAt)}</p>
                      {booking.expiresAt && ACTIVE_BOOKING_STATUSES.includes(booking.status) ? (
                        <p className="mt-0.5 inline-flex items-center gap-1 text-[11px] font-medium text-sun-700">
                          <Clock className="h-3 w-3" aria-hidden /> by {formatDateTime(booking.expiresAt)}
                        </p>
                      ) : booking.approvedAt ? (
                        <p className="mt-0.5 text-[11px] text-ink-400">Approved {formatDateTime(booking.approvedAt)}</p>
                      ) : null}
                    </td>
                    <td className="px-4 py-3">
                      <BookingStatusPill status={booking.status} />
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Button size="sm" variant={ACTIVE_BOOKING_STATUSES.includes(booking.status) ? 'dark' : 'outline'} onClick={() => openBooking(booking)}>
                        {ACTIVE_BOOKING_STATUSES.includes(booking.status) ? 'Review' : 'Open'}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex items-center justify-between border-t border-ink/8 bg-paper/30 px-5 py-2.5 text-[11.5px] text-ink-400">
            <Pagination page={currentPage} pageSize={BOOKING_PAGE_SIZE} total={visible.length} onPageChange={setPage} />
            <span>Times shown in IST</span>
          </div>
        </div>
      )}

      {/* Detail + action modal */}
      <Modal
        open={Boolean(selected)}
        onOpenChange={(open) => {
          if (!open) closeModal();
        }}
        title={selected ? `${selected.bookingRef} · Parking ${selected.parkingNumber}` : 'Booking request'}
        description={selected ? `${selected.customerName} · ${selected.projectName} · ${selected.blockName} · ${selected.basementName}` : undefined}
        size="xl"
        footer={
          selected ? (
            action ? (
              <>
                <Button variant="outline" onClick={() => setAction(null)} disabled={busy !== null}>
                  Back
                </Button>
                <Button
                  variant={action === 'reject' || action === 'revoke' || action === 'cancel' ? 'danger' : 'primary'}
                  loading={busy === action}
                  disabled={busy !== null}
                  onClick={() => void confirmAction()}
                >
                  {confirmLabel(action, selected)}
                </Button>
              </>
            ) : (
              <div className="flex w-full flex-wrap items-center justify-end gap-2">
                <Button variant="outline" onClick={closeModal} disabled={busy !== null}>
                  Close
                </Button>
                {canReview && selected.status === 'submitted' ? (
                  <Button variant="outline" loading={busy === 'start'} disabled={busy !== null} onClick={() => void runStartReview(selected)} leftIcon={<Eye className="h-4 w-4" />}>
                    Start review
                  </Button>
                ) : null}
                {canReview && (isPendingSelected || (isAllocatedSelected && selected.status === 'allocated')) ? (
                  <Button variant="outline" disabled={busy !== null} onClick={() => beginAction('note')} leftIcon={<MessageSquarePlus className="h-4 w-4" />}>
                    {isPendingSelected ? 'Add note' : 'Add remark'}
                  </Button>
                ) : null}
                {canDecide && isPendingSelected ? (
                  <>
                    <Button variant="outline" disabled={busy !== null} onClick={() => beginAction('cancel')} leftIcon={<Ban className="h-4 w-4" />}>
                      Cancel
                    </Button>
                    <Button variant="danger" disabled={busy !== null} onClick={() => beginAction('reject')} leftIcon={<XCircle className="h-4 w-4" />}>
                      Reject
                    </Button>
                  </>
                ) : null}
                {canDecide && isPendingSelected ? (
                  <Button disabled={busy !== null} onClick={() => beginAction('approve')} leftIcon={<CheckCircle2 className="h-4 w-4" />}>
                    Approve & allot
                  </Button>
                ) : null}
                {canReassign && (isPendingSelected || isAllocatedSelected) ? (
                  <Button variant="outline" disabled={busy !== null} onClick={() => beginAction('reassign')} leftIcon={<Shuffle className="h-4 w-4" />}>
                    Reassign bay
                  </Button>
                ) : null}
                {canLetter && isAllocatedSelected ? (
                  <Button variant="outline" disabled={busy !== null} onClick={() => beginAction('letter')} leftIcon={<FileCheck2 className="h-4 w-4" />}>
                    {selected.status === 'approved' ? 'Generate letter' : 'Reissue letter'}
                  </Button>
                ) : null}
                {canRevoke && isAllocatedSelected ? (
                  <Button variant="danger" disabled={busy !== null} onClick={() => beginAction('revoke')} leftIcon={<ShieldX className="h-4 w-4" />}>
                    Revoke allocation
                  </Button>
                ) : null}
                {!canDoAnything || (!isPendingSelected && !isAllocatedSelected) ? (
                  <span className="mr-auto text-[12px] text-ink-400">
                    {!canDoAnything ? 'Your role has view-only access to requests.' : 'This request is closed — no further actions are available.'}
                  </span>
                ) : null}
              </div>
            )
          ) : null
        }
      >
        {selected ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center gap-2">
              <BookingStatusPill status={selected.status} />
              <SlotTypePill type={selected.slotType} />
              {selected.documentRef ? (
                <span className="inline-flex items-center gap-1 rounded-md border border-brand-200 bg-brand-50 px-2.5 py-1 text-[11px] font-semibold leading-none text-brand-700">
                  <FileText className="h-3 w-3" aria-hidden /> {selected.documentRef}
                </span>
              ) : null}
            </div>

            {/* Inline action panel */}
            {action ? (
              <div className="rounded-lg border border-brand-200 bg-brand-50/60 p-4 sm:p-5">
                <div className="flex items-start gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-white text-brand-700 shadow-sm">
                    {actionIcon(action)}
                  </span>
                  <div>
                    <p className="text-[14px] font-bold text-ink">{actionTitle(action, selected)}</p>
                    <p className="mt-0.5 text-[12.5px] leading-relaxed text-ink-500">{actionHelp(action, selected)}</p>
                  </div>
                </div>

                <div className="mt-4 space-y-3">
                  {actionError ? (
                    <Alert tone="error" title="Action not completed">
                      {actionError}
                    </Alert>
                  ) : null}

                  {action === 'reassign' ? (
                    <div>
                      <label htmlFor="reassign-slot" className="field-label">
                        Replacement parking bay <span className="text-brand-600">*</span>
                      </label>
                      <select
                        id="reassign-slot"
                        value={newSlotId}
                        onChange={(e) => setNewSlotId(e.target.value)}
                        className="field-select"
                        disabled={busy !== null}
                      >
                        <option value="">Select an available bay in {selected.blockName}…</option>
                        {reassignOptions.map((slot) => (
                          <option key={slot.id} value={slot.id}>
                            {slot.parkingNumber} · {SLOT_TYPE_META[slot.slotType]?.short ?? slot.slotType} · {slot.floorOrZone} ·{' '}
                            {SLOT_STATUS_META[slot.status]?.short ?? slot.status}
                            {slot.status === 'locked' ? ' (held by this customer)' : ''}
                          </option>
                        ))}
                      </select>
                      {reassignOptions.length === 0 ? (
                        <p className="mt-1.5 text-[12px] font-medium text-sun-800">
                          No other available bays were found in {selected.blockName}. Free a bay first or choose another action.
                        </p>
                      ) : (
                        <p className="mt-1.5 text-[12px] text-ink-400">
                          {reassignOptions.length} eligible bay{reassignOptions.length === 1 ? '' : 's'}. Only bays in the resident’s registered
                          block can be assigned.
                        </p>
                      )}
                    </div>
                  ) : null}

                  {action !== 'letter' || selected.status !== 'approved' ? (
                    <div>
                      <label htmlFor="action-text" className="field-label">
                        {actionLabel(action, selected)}{' '}
                        {requiresText(action, selected) ? <span className="text-brand-600">*</span> : <span className="font-normal text-ink-300">(optional)</span>}
                      </label>
                      <textarea
                        id="action-text"
                        rows={3}
                        value={actionText}
                        onChange={(e) => setActionText(e.target.value)}
                        maxLength={action === 'reject' || action === 'revoke' ? 500 : 300}
                        className="field-textarea resize-none"
                        placeholder={actionPlaceholder(action, selected)}
                        disabled={busy !== null}
                      />
                      <p className="mt-1 text-right text-[11px] text-ink-300">{actionText.length}/{action === 'reject' || action === 'revoke' ? 500 : 300}</p>
                    </div>
                  ) : (
                    <div>
                      <label htmlFor="action-text" className="field-label">
                        Reissue note <span className="font-normal text-ink-300">(optional)</span>
                      </label>
                      <textarea
                        id="action-text"
                        rows={2}
                        value={actionText}
                        onChange={(e) => setActionText(e.target.value)}
                        maxLength={240}
                        className="field-textarea resize-none"
                        placeholder="e.g. Corrected spelling of resident name"
                        disabled={busy !== null}
                      />
                    </div>
                  )}
                </div>
              </div>
            ) : null}

            {selected.status === 'approved' && !selected.documentId ? (
              <Alert tone="warning" title="Allotment letter pending">
                Approval is committed, but the automatic PDF letter has not been generated yet. Use “Generate letter” to retry; the system also
                retries automatically.
              </Alert>
            ) : null}

            {/* Summary */}
            <div className="grid gap-5 lg:grid-cols-[1.05fr_0.95fr]">
              <div className="space-y-4">
                <section className="rounded-lg border border-ink/8 bg-paper/40 p-4 sm:p-5">
                  <h3 className="text-[13px] font-bold uppercase tracking-[0.1em] text-ink-400">Request details</h3>
                  <dl className="mt-3.5 grid grid-cols-2 gap-x-5 gap-y-3.5">
                    <FieldItem label="Booking ref" value={<span className="font-mono">{selected.bookingRef}</span>} />
                    <FieldItem label="Resident" value={`${selected.customerName}${selected.customerCode ? ` (${selected.customerCode})` : ''}`} />
                    <FieldItem label="Email" value={selected.customerEmail} />
                    <FieldItem label="Mobile" value={selected.customerMobile} />
                    <FieldItem label="Flat / unit" value={selected.flatNumber} />
                    <FieldItem label="Slot type" value={SLOT_TYPE_META[selected.slotType]?.label ?? selected.slotType} />
                    <FieldItem label="Project" value={selected.projectName} />
                    <FieldItem label="Block" value={selected.blockName} />
                    <FieldItem label="Basement" value={selected.basementName} />
                    <FieldItem label="Zone / dimensions" value={`${selected.floorOrZone}${selected.dimensions ? ` · ${selected.dimensions}` : ''}`} />
                    <FieldItem label="Allocation ref" value={selected.allocationRef ? <span className="font-mono">{selected.allocationRef}</span> : '—'} />
                    <FieldItem label="Letter ref" value={selected.documentRef ? <span className="break-all font-mono text-[11px]">{selected.documentRef}</span> : '—'} />
                    <FieldItem label="Submitted" value={formatDateTime(selected.submittedAt)} />
                    <FieldItem
                      label="Approved"
                      value={selected.approvedAt ? `${formatDateTime(selected.approvedAt)}${selected.approvedByName ? ` · ${selected.approvedByName}` : ''}` : '—'}
                    />
                    {selected.reviewedByName ? <FieldItem label="Picked up by" value={selected.reviewedByName} /> : null}
                    {selected.expiresAt && ACTIVE_BOOKING_STATUSES.includes(selected.status) ? (
                      <FieldItem label="Decision due" value={formatDateTime(selected.expiresAt)} tone="warn" />
                    ) : null}
                  </dl>
                  {selected.note ? (
                    <div className="mt-4 rounded-md bg-white px-3.5 py-3 text-[12.5px] leading-relaxed text-ink-600 ring-1 ring-ink/8">
                      <p className="mb-1 text-[10.5px] font-bold uppercase tracking-wider text-ink-300">Resident note</p>
                      {selected.note}
                    </div>
                  ) : null}
                  {selected.rejectionReason ? (
                    <div className="mt-3 rounded-md bg-red-50 px-3.5 py-3 text-[12.5px] leading-relaxed text-red-700 ring-1 ring-red-200">
                      <p className="mb-1 text-[10.5px] font-bold uppercase tracking-wider text-red-500">Rejection reason</p>
                      {selected.rejectionReason}
                    </div>
                  ) : null}
                  {selected.cancellationReason ? (
                    <div className="mt-3 rounded-md bg-paper px-3.5 py-3 text-[12.5px] leading-relaxed text-ink-600 ring-1 ring-ink/8">
                      <p className="mb-1 text-[10.5px] font-bold uppercase tracking-wider text-ink-300">Cancellation / revocation</p>
                      {selected.cancellationReason}
                    </div>
                  ) : null}
                </section>

                {canManageQueue ? (
                  <section className="rounded-lg border border-ink/8 bg-white p-4 sm:p-5">
                    <h3 className="flex items-center gap-2 text-[13px] font-bold uppercase tracking-[0.1em] text-ink-400">
                      <ListOrdered className="h-3.5 w-3.5" aria-hidden /> Queue priority
                    </h3>
                    <p className="mt-1 text-[12px] leading-relaxed text-ink-400">
                      Higher priority is served first among comparable requests in the same project and stage. Changes are
                      audit-logged; the resident sees only their resulting queue position.
                    </p>
                    <div className="mt-3 flex flex-wrap items-end gap-2.5">
                      <div>
                        <label htmlFor="queue-priority" className="field-label">
                          Priority
                        </label>
                        <select
                          id="queue-priority"
                          value={priority}
                          onChange={(e) => setPriority(Number(e.target.value))}
                          className="field-select w-[150px]"
                          disabled={priorityBusy}
                        >
                          {Array.from({ length: 11 }, (_, value) => (
                            <option key={value} value={value}>
                              {value === 0 ? '0 · Normal' : `${value} · ${value >= 8 ? 'Urgent' : value >= 4 ? 'Elevated' : 'Low'}`}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="min-w-[180px] flex-1">
                        <label htmlFor="queue-priority-reason" className="field-label">
                          Reason <span className="font-normal text-ink-300">(optional, internal)</span>
                        </label>
                        <input
                          id="queue-priority-reason"
                          value={priorityReason}
                          onChange={(e) => setPriorityReason(e.target.value)}
                          maxLength={300}
                          className="field-input"
                          placeholder="e.g. accessibility need, office escalation"
                          disabled={priorityBusy}
                        />
                      </div>
                      <Button
                        size="sm"
                        variant="outline"
                        loading={priorityBusy}
                        disabled={priority === (selected.queuePriority ?? 0) && !priorityReason.trim()}
                        onClick={() => void applyPriority()}
                      >
                        Apply priority
                      </Button>
                    </div>
                    {priorityError ? (
                      <p className="mt-2 text-[12px] font-medium text-red-600" role="alert">
                        {priorityError}
                      </p>
                    ) : null}
                  </section>
                ) : null}

                {selected.documentId ? (
                  <Button
                    variant="outline"
                    leftIcon={<Download className="h-4 w-4" />}
                    loading={busy === 'download'}
                    onClick={() => {
                      setBusy('download');
                      downloadDocumentFile(selected.documentId as string)
                        .then(() => toast.success('Download started', 'Latest allotment letter'))
                        .catch((err) => toast.error('Download failed', getErrorMessage(err)))
                        .finally(() => setBusy(null));
                    }}
                  >
                    Download latest letter
                  </Button>
                ) : null}
              </div>

              <section className="rounded-lg border border-ink/8 bg-white p-4 sm:p-5">
                <h3 className="flex items-center gap-2 text-[13px] font-bold uppercase tracking-[0.1em] text-ink-400">
                  <History className="h-3.5 w-3.5" aria-hidden /> Timeline
                </h3>
                <ol className="mt-4">
                  {selected.timeline.map((item, index) => {
                    const last = index === selected.timeline.length - 1;
                    return (
                      <li key={`${item.at}-${index}`} className="relative flex gap-3 pb-4 last:pb-0">
                        {!last ? <span className="absolute left-[11px] top-6 h-[calc(100%-16px)] w-px bg-ink/10" aria-hidden /> : null}
                        <span
                          className={cn(
                            'relative z-10 mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg border text-[10px] font-bold',
                            item.type === 'approved'
                              ? 'border-leaf-200 bg-leaf-50 text-leaf-700'
                              : item.type === 'rejected' || item.type === 'revoked'
                                ? 'border-red-200 bg-red-50 text-red-600'
                                : item.type === 'expired'
                                  ? 'border-sun-200 bg-sun-50 text-sun-700'
                                  : 'border-sky-ink-200 bg-sky-ink-50 text-sky-ink-700',
                          )}
                        >
                          {index + 1}
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="text-[12.5px] font-semibold leading-snug text-ink">{item.label}</p>
                          {item.note ? (
                            <p className="mt-1 rounded-lg bg-paper px-2.5 py-1.5 text-[12px] leading-relaxed text-ink-600">{item.note}</p>
                          ) : null}
                          <p className="mt-0.5 text-[11px] text-ink-400">
                            {formatDateTime(item.at)} · {item.byName}
                            {item.byRole && item.byRole !== 'system' ? ` (${item.byRole})` : ''}
                          </p>
                        </div>
                      </li>
                    );
                  })}
                </ol>
              </section>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}

// ── Small helpers ───────────────────────────────────────────────────────────

function FieldItem({ label, value, tone }: { label: string; value: React.ReactNode; tone?: 'warn' }) {
  return (
    <div className="min-w-0">
      <dt className="text-[10px] font-bold uppercase tracking-[0.12em] text-ink-300">{label}</dt>
      <dd className={cn('mt-0.5 break-words text-[12.5px] font-medium leading-snug', tone === 'warn' ? 'text-sun-800' : 'text-ink-700')}>{value}</dd>
    </div>
  );
}

function actionTitle(action: ActionKind, b: BookingDoc): string {
  switch (action) {
    case 'approve':
      return `Approve ${b.bookingRef} and allot parking ${b.parkingNumber}?`;
    case 'reject':
      return `Reject ${b.bookingRef}?`;
    case 'cancel':
      return `Cancel ${b.bookingRef}?`;
    case 'revoke':
      return `Revoke the allocation for ${b.bookingRef}?`;
    case 'reassign':
      return `Move ${b.bookingRef} to a different parking bay`;
    case 'note':
      return ACTIVE_BOOKING_STATUSES.includes(b.status) ? 'Add an internal review note' : 'Add a remark to the timeline';
    case 'letter':
      return b.status === 'approved' ? 'Generate the allotment letter' : 'Reissue the allotment letter';
  }
}

function actionHelp(action: ActionKind, b: BookingDoc): string {
  switch (action) {
    case 'approve':
      return `Approval commits allocation reference to the resident, marks parking ${b.parkingNumber} as allocated, and automatically generates the PDF allotment letter. The resident is notified.`;
    case 'reject':
      return 'The request will be declined, the bay released back to the board (if active), and the resident notified with your reason.';
    case 'cancel':
      return 'The pending request is withdrawn by the society office and the bay released. The resident is notified of the cancellation.';
    case 'revoke':
      return 'The allotment is cancelled, the bay released, the active allotment letter revoked, and the resident notified. This does not delete booking history.';
    case 'reassign':
      return ACTIVE_BOOKING_STATUSES.includes(b.status)
        ? 'The pending request is moved to the replacement bay, releasing the current bay. The resident is notified.'
        : 'A new allocation is recorded for the replacement bay, the old allocation is marked transferred, and a new version of the letter is issued.';
    case 'note':
      return 'Notes are appended to the booking timeline and audit log. Do not include passwords or sensitive personal data.';
    case 'letter':
      return b.status === 'approved'
        ? 'Retries PDF generation for the approved booking and marks it allocated when successful.'
        : 'Generates a new version of the allotment letter, supersedes the previous version, and notifies the resident.';
  }
}

function actionLabel(action: ActionKind, b: BookingDoc): string {
  switch (action) {
    case 'approve':
      return 'Approval note';
    case 'reject':
      return 'Rejection reason';
    case 'cancel':
      return 'Cancellation reason';
    case 'revoke':
      return 'Revocation reason';
    case 'reassign':
      return b.status === 'occupied' ? 'Reason / handover note' : 'Reassignment note';
    case 'note':
      return 'Review note';
    case 'letter':
      return 'Reissue note';
  }
}

function requiresText(action: ActionKind, b: BookingDoc): boolean {
  if (action === 'reject' || action === 'revoke' || action === 'note') return true;
  if (action === 'reassign' && b.status === 'occupied') return true;
  return false;
}

function actionPlaceholder(action: ActionKind, b: BookingDoc): string {
  switch (action) {
    case 'approve':
      return 'Optional note for the timeline, e.g. verified resident details.';
    case 'reject':
      return 'Explain why this request is being rejected (shared with the resident).';
    case 'cancel':
      return 'Optional reason shared with the resident.';
    case 'revoke':
      return 'Explain why the allocation is being revoked (shared with the resident).';
    case 'reassign':
      return b.status === 'occupied'
        ? 'Describe why the occupied bay is being reassigned (required).'
        : 'Optional note about the bay change.';
    case 'note':
      return 'Internal note — visible to staff on the timeline and audit log.';
    case 'letter':
      return '';
  }
}

function confirmLabel(action: ActionKind, b: BookingDoc): string {
  switch (action) {
    case 'approve':
      return 'Approve & generate letter';
    case 'reject':
      return 'Reject request';
    case 'cancel':
      return 'Cancel request';
    case 'revoke':
      return 'Revoke allocation';
    case 'reassign':
      return b.status === 'occupied' ? 'Reassign occupied bay' : ACTIVE_BOOKING_STATUSES.includes(b.status) ? 'Reassign request' : 'Reassign & reissue letter';
    case 'note':
      return 'Save note';
    case 'letter':
      return b.status === 'approved' ? 'Generate letter' : 'Reissue letter';
  }
}

function actionIcon(action: ActionKind) {
  switch (action) {
    case 'approve':
      return <CheckCircle2 className="h-4.5 w-4.5" aria-hidden />;
    case 'reject':
      return <XCircle className="h-4.5 w-4.5" aria-hidden />;
    case 'cancel':
      return <Ban className="h-4.5 w-4.5" aria-hidden />;
    case 'revoke':
      return <ShieldX className="h-4.5 w-4.5" aria-hidden />;
    case 'reassign':
      return <Shuffle className="h-4.5 w-4.5" aria-hidden />;
    case 'note':
      return <MessageSquarePlus className="h-4.5 w-4.5" aria-hidden />;
    case 'letter':
      return <FileCheck2 className="h-4.5 w-4.5" aria-hidden />;
  }
}

// Keep referenced icon imports for future status chips.
void RefreshCw;
void TimerOff;
void MapPin;
void BOOKING_STATUS_META;
void tsToMillis;
void SLOT_TYPE_META;
