import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import {
  ArrowLeft,
  Ban,
  CalendarClock,
  CheckCircle2,
  Clock,
  Download,
  FileCheck2,
  FileText,
  History,
  MapPin,
  MessageSquareText,
  RefreshCw,
  ShieldX,
  TimerOff,
  XCircle,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog, Modal } from '@/components/ui/Dialog';
import { Alert, EmptyState, PageLoader } from '@/components/ui/primitives';
import { BookingStatusPill } from '@/components/StatusPills';
import { QueueStatusCard } from '@/components/features/QueueStatusCard';
import { BasementDirectionsCard } from '@/components/features/BasementDirectionsCard';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { useBooking, useMyBookings } from '@/hooks/useBookings';
import { useMyDocuments } from '@/hooks/useDocuments';
import { useCountdown } from '@/hooks/useCountdown';
import { api } from '@/lib/api';
import { ACTIVE_BOOKING_STATUSES, BOOKING_STATUS_META, SLOT_TYPE_META } from '@/lib/constants';
import { downloadDocumentFile } from '@/lib/documents';
import { cn, formatCountdown, formatDateTime, getErrorMessage, tsToMillis } from '@/lib/utils';
import type { BookingDoc, DocumentDoc, TimelineEvent } from '@/types';

const TIMELINE_ICON: Record<string, typeof Clock> = {
  submitted: Clock,
  under_review: History,
  note: MessageSquareText,
  approved: CheckCircle2,
  rejected: XCircle,
  expired: TimerOff,
  cancelled: Ban,
  reassigned: RefreshCw,
  revoked: ShieldX,
  occupied: CheckCircle2,
};

function statusIcon(type: string) {
  return TIMELINE_ICON[type] ?? Clock;
}

export default function BookingDetailPage() {
  const { bookingId } = useParams<{ bookingId: string }>();
  const { profile } = useAuth();
  const { booking, loading, error, notFound } = useBooking(bookingId);
  const { documents } = useMyDocuments(profile?.uid, true);
  const { bookings: allMine } = useMyBookings(profile?.uid, true);
  const navigate = useNavigate();
  const toast = useToast();

  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const expiry = tsToMillis(booking?.expiresAt);
  const countdown = useCountdown(booking && ACTIVE_BOOKING_STATUSES.includes(booking.status) ? expiry : null);

  const bookingDocs = useMemo(
    () => (booking ? documents.filter((d) => d.bookingId === booking.id) : []),
    [documents, booking],
  );
  const activeLetter = bookingDocs.find((d) => d.type === 'allotment_letter' && d.status === 'active') ?? null;

  if (loading) return <PageLoader label="Loading your request…" />;

  if (notFound || !booking) {
    return (
      <EmptyState
        icon={<FileText className="h-5.5 w-5.5" />}
        title={error ? 'We could not load this request' : 'Request not found'}
        description={error ?? 'This booking request does not exist, or it belongs to another resident.'}
        action={
          <Button variant="outline" onClick={() => navigate('/portal/bookings')} leftIcon={<ArrowLeft className="h-4 w-4" />}>
            Back to my requests
          </Button>
        }
      />
    );
  }

  const isActive = ACTIVE_BOOKING_STATUSES.includes(booking.status);
  const isAllocated = ['approved', 'allocated', 'occupied'].includes(booking.status);
  const statusMeta = BOOKING_STATUS_META[booking.status];
  const canCancel = isActive;

  const handleCancel = async () => {
    setCancelling(true);
    setCancelError(null);
    try {
      const res = await api.cancelBooking({ bookingId: booking.id, reason: cancelReason.trim() || undefined });
      toast.success('Request cancelled', res.message);
      setCancelOpen(false);
      setCancelReason('');
    } catch (err) {
      setCancelError(getErrorMessage(err, 'Could not cancel this request.'));
    } finally {
      setCancelling(false);
    }
  };

  const handleDownload = async (doc: DocumentDoc) => {
    setDownloadingId(doc.id);
    try {
      await downloadDocumentFile(doc.id);
      toast.success('Download started', doc.fileName);
    } catch (err) {
      toast.error('Download failed', getErrorMessage(err));
    } finally {
      setDownloadingId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link to="/portal/bookings" className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-ink-500 transition hover:text-ink">
          <ArrowLeft className="h-4 w-4" aria-hidden /> All my requests
        </Link>
        <Link to="/portal/find" className="inline-flex items-center gap-1.5 text-[13px] font-semibold text-brand-700 hover:underline">
          Find another parking bay
        </Link>
      </div>

      {/* Header card */}
      <div className="relative overflow-hidden rounded-lg bg-ink p-6 text-white sm:p-8">
        <div className="pointer-events-none absolute -right-24 -top-28 h-72 w-72 rounded-full bg-brand-600/30 blur-3xl" aria-hidden />
        <div className="relative flex flex-col gap-6 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-white/45">Booking request</p>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              <h1 className="font-display text-[32px] font-extrabold leading-none tracking-tight text-white sm:text-[38px]">
                Parking {booking.parkingNumber}
              </h1>
              <BookingStatusPill status={booking.status} />
            </div>
            <p className="mt-3 text-[13.5px] text-white/60">
              <span className="font-mono text-white/80">{booking.bookingRef}</span> · {SLOT_TYPE_META[booking.slotType]?.label ?? booking.slotType} ·{' '}
              {booking.floorOrZone} · Flat {booking.flatNumber}
            </p>
            <p className="mt-1.5 flex items-center gap-1.5 text-[13px] text-white/55">
              <MapPin className="h-3.5 w-3.5" aria-hidden />
              {booking.projectName} · {booking.blockName} · {booking.basementName}
            </p>
          </div>

          {isActive && countdown.expired ? (
            <div className="rounded-lg border border-sun-400/40 bg-sun-500/15 px-4 py-3 text-[12.5px] text-sun-100">
              <p className="font-semibold text-white">Review window passed</p>
              <p className="mt-0.5">This request is due to expire and release the bay automatically.</p>
            </div>
          ) : isActive && expiry ? (
            <div className="rounded-lg border border-white/12 bg-white/[0.06] px-5 py-3.5 text-center">
              <p className="text-[10px] font-bold uppercase tracking-[0.15em] text-white/45">Decision window</p>
              <p className="mt-1 font-mono text-[24px] font-bold leading-none tabular-nums text-white">{formatCountdown(countdown.remainingMs)}</p>
              <p className="mt-1.5 text-[11px] text-white/45">until {formatDateTime(expiry)}</p>
            </div>
          ) : null}
        </div>
      </div>

      {/* Status explanation banner */}
      <div
        className={cn(
          'flex flex-col gap-4 rounded-lg border p-5 sm:flex-row sm:items-center sm:justify-between',
          booking.status === 'allocated' || booking.status === 'occupied'
            ? 'border-leaf-200 bg-leaf-50'
            : ['rejected', 'expired', 'cancelled'].includes(booking.status)
              ? 'border-ink/10 bg-white'
              : 'border-sky-ink-200 bg-sky-ink-50',
        )}
      >
        <div className="flex items-start gap-3.5">
          <span
            className={cn(
              'flex h-10 w-10 shrink-0 items-center justify-center rounded-md',
              isAllocated ? 'bg-white text-leaf-700' : isActive ? 'bg-white text-sky-ink-700' : 'bg-paper text-ink-400',
            )}
          >
            {isAllocated ? <CheckCircle2 className="h-5 w-5" aria-hidden /> : isActive ? <Clock className="h-5 w-5" aria-hidden /> : <XCircle className="h-5 w-5" aria-hidden />}
          </span>
          <div>
            <p className="text-[14px] font-bold text-ink">{statusMeta.label}</p>
            <p className="mt-0.5 text-[13px] leading-relaxed text-ink-500">
              {booking.status === 'allocated' && activeLetter
                ? 'Congratulations — this parking space is allotted to you and your PDF allotment letter is ready.'
                : booking.status === 'approved'
                  ? 'Your request was approved. The allotment letter is being generated and will appear here shortly.'
                  : booking.status === 'allocated' && !activeLetter
                    ? 'Your parking is allotted. The allotment letter is being prepared — it will appear here as soon as it is ready.'
                    : booking.status === 'occupied'
                      ? 'Handover has been recorded and the bay is marked occupied on the board.'
                      : statusMeta.description}
            </p>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {activeLetter ? (
            <Button onClick={() => void handleDownload(activeLetter)} loading={downloadingId === activeLetter.id} leftIcon={<Download className="h-4 w-4" />}>
              Download allotment letter
            </Button>
          ) : booking.status === 'approved' ? (
            <span className="inline-flex items-center gap-2 rounded-md border border-ink/10 bg-white px-3.5 py-2 text-[12.5px] font-semibold text-ink-500">
              <RefreshCw className="h-3.5 w-3.5 animate-spin text-brand-600" aria-hidden /> Generating letter…
            </span>
          ) : null}
          {canCancel ? (
            <Button variant="outline" onClick={() => setCancelOpen(true)} leftIcon={<Ban className="h-4 w-4" />}>
              Cancel request
            </Button>
          ) : null}
        </div>
      </div>

      {booking.status === 'approved' && activeLetter ? (
        <Alert tone="success" title="Approved and letter ready">
          Your request was approved and the allotment letter has been generated. Download it above.
        </Alert>
      ) : null}

      <QueueStatusCard bookingId={booking.id} status={booking.status} />

      <BasementDirectionsCard basementId={booking.basementId} parkingNumber={booking.parkingNumber} />

      <div className="grid gap-5 lg:grid-cols-[1.15fr_0.85fr]">
        {/* Details */}
        <div className="space-y-5">
          <section className="card p-5 sm:p-6">
            <h2 className="font-display text-[18px] font-bold tracking-tight text-ink">Request details</h2>
            <dl className="mt-4 grid gap-x-6 gap-y-4 sm:grid-cols-2">
              <Detail label="Booking reference" value={<span className="font-mono">{booking.bookingRef}</span>} />
              <Detail label="Booking status" value={statusMeta.label} />
              <Detail label="Parking number" value={booking.parkingNumber} />
              <Detail label="Parking type" value={SLOT_TYPE_META[booking.slotType]?.label ?? booking.slotType} />
              <Detail label="Project" value={booking.projectName} />
              <Detail label="Block / tower" value={booking.blockName} />
              <Detail label="Basement" value={booking.basementName} />
              <Detail label="Zone & dimensions" value={`${booking.floorOrZone}${booking.dimensions ? ` · ${booking.dimensions}` : ''}`} />
              <Detail label="Resident" value={`${booking.customerName}${booking.customerCode ? ` (${booking.customerCode})` : ''}`} />
              <Detail label="Flat / unit" value={booking.flatNumber} />
              <Detail label="Submitted on" value={formatDateTime(booking.submittedAt)} />
              <Detail label="Last updated" value={formatDateTime(booking.updatedAt)} />
              {booking.reviewedByName ? <Detail label="Reviewed by" value={booking.reviewedByName} /> : null}
              {booking.approvedByName ? <Detail label="Approved & allotted by" value={`${booking.approvedByName} · ${formatDateTime(booking.approvedAt)}`} /> : null}
              {booking.allocationRef ? <Detail label="Allocation reference" value={<span className="font-mono">{booking.allocationRef}</span>} /> : null}
              {booking.documentRef ? <Detail label="Letter reference" value={<span className="font-mono text-[12px]">{booking.documentRef}</span>} /> : null}
              {booking.note ? <Detail label="Your note" value={booking.note} className="sm:col-span-2" /> : null}
              {booking.rejectionReason ? (
                <Detail label="Reason for rejection" value={booking.rejectionReason} className="sm:col-span-2" tone="danger" />
              ) : null}
              {booking.cancellationReason ? (
                <Detail label="Cancellation reason" value={booking.cancellationReason} className="sm:col-span-2" />
              ) : null}
            </dl>
          </section>

          {/* Documents for this booking */}
          {bookingDocs.length > 0 ? (
            <section className="card p-5 sm:p-6">
              <h2 className="flex items-center gap-2 font-display text-[18px] font-bold tracking-tight text-ink">
                <FileText className="h-4.5 w-4.5 text-brand-600" aria-hidden /> Documents for this request
              </h2>
              <div className="mt-4 space-y-2.5">
                {bookingDocs.map((doc) => (
                  <div key={doc.id} className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-ink/8 bg-paper/40 px-4 py-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-white text-brand-600 shadow-sm">
                        <FileCheck2 className="h-4 w-4" aria-hidden />
                      </span>
                      <div className="min-w-0">
                        <p className="truncate text-[13px] font-semibold text-ink">{doc.label ?? doc.fileName}</p>
                        <p className="truncate font-mono text-[11px] text-ink-400">
                          {doc.docRef} · v{doc.version}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <DocumentStatusPill status={doc.status} />
                      <Button
                        size="sm"
                        variant="outline"
                        loading={downloadingId === doc.id}
                        onClick={() => void handleDownload(doc)}
                        leftIcon={<Download className="h-3.5 w-3.5" />}
                      >
                        PDF
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
              <p className="mt-3 text-[12px] text-ink-400">
                Older versions are retained for your records and marked as superseded or revoked.
              </p>
            </section>
          ) : null}

          {/* Other requests (allocation history) */}
          {allMine.length > 1 ? (
            <section className="card p-5 sm:p-6">
              <h2 className="font-display text-[18px] font-bold tracking-tight text-ink">Allocation history</h2>
              <p className="mt-1 text-[12.5px] text-ink-400">Your other parking requests in this society.</p>
              <div className="mt-4 divide-y divide-ink/6">
                {allMine
                  .filter((b) => b.id !== booking.id)
                  .slice(0, 6)
                  .map((b) => (
                    <MiniBookingRow key={b.id} booking={b} />
                  ))}
              </div>
            </section>
          ) : null}
        </div>

        {/* Timeline */}
        <aside>
          <section className="card p-5 sm:p-6">
            <h2 className="flex items-center gap-2 font-display text-[18px] font-bold tracking-tight text-ink">
              <History className="h-4.5 w-4.5 text-brand-600" aria-hidden /> Request timeline
            </h2>
            <p className="mt-1 text-[12.5px] text-ink-400">Every step is recorded for transparency.</p>
            <ol className="mt-5 space-y-0">
              {booking.timeline.map((item, index) => (
                <TimelineRow key={`${item.at}-${index}`} item={item} last={index === booking.timeline.length - 1} />
              ))}
            </ol>
          </section>
        </aside>
      </div>

      {/* Cancel dialog */}
      <Modal
        open={cancelOpen}
        onOpenChange={(open) => {
          if (!cancelling) {
            setCancelOpen(open);
            if (!open) {
              setCancelError(null);
              setCancelReason('');
            }
          }
        }}
        title="Cancel this parking request?"
        description={`Request ${booking.bookingRef} for parking ${booking.parkingNumber} will be withdrawn and the bay released back to the board.`}
        size="sm"
        footer={
          <>
            <Button variant="outline" onClick={() => setCancelOpen(false)} disabled={cancelling}>
              Keep request
            </Button>
            <Button variant="danger" loading={cancelling} onClick={() => void handleCancel()}>
              Cancel request
            </Button>
          </>
        }
      >
        {cancelError ? (
          <Alert tone="error" className="mb-4">
            {cancelError}
          </Alert>
        ) : null}
        <label htmlFor="cancel-reason" className="field-label">
          Reason <span className="font-normal text-ink-300">(optional)</span>
        </label>
        <textarea
          id="cancel-reason"
          rows={3}
          value={cancelReason}
          onChange={(e) => setCancelReason(e.target.value)}
          maxLength={300}
          className="field-textarea resize-none"
          placeholder="Let the society office know why you are cancelling…"
          disabled={cancelling}
        />
        <p className="mt-2 text-[12px] leading-relaxed text-ink-400">
          If you have already been allocated a bay, cancelling online is not available — please contact the society office.
        </p>
      </Modal>
    </div>
  );
}

function Detail({ label, value, className, tone }: { label: string; value: React.ReactNode; className?: string; tone?: 'danger' }) {
  return (
    <div className={className}>
      <dt className="text-[10.5px] font-bold uppercase tracking-[0.12em] text-ink-300">{label}</dt>
      <dd className={cn('mt-1 break-words text-[13.5px] font-medium leading-relaxed', tone === 'danger' ? 'text-red-700' : 'text-ink-700')}>{value}</dd>
    </div>
  );
}

function TimelineRow({ item, last }: { item: TimelineEvent; last: boolean }) {
  const Icon = statusIcon(item.type);
  const tone =
    item.type === 'approved' || item.type === 'occupied'
      ? 'bg-leaf-50 text-leaf-700 border-leaf-200'
      : item.type === 'rejected' || item.type === 'revoked'
        ? 'bg-red-50 text-red-600 border-red-200'
        : item.type === 'expired'
          ? 'bg-sun-50 text-sun-700 border-sun-200'
          : item.type === 'cancelled'
            ? 'bg-slate-100 text-slate-600 border-slate-200'
            : 'bg-sky-ink-50 text-sky-ink-700 border-sky-ink-200';
  return (
    <li className="relative flex gap-3.5 pb-5 last:pb-0">
      {!last ? <span className="absolute left-[15px] top-8 h-[calc(100%-24px)] w-px bg-ink/10" aria-hidden /> : null}
      <span className={cn('relative z-10 flex h-8 w-8 shrink-0 items-center justify-center rounded-md border', tone)}>
        <Icon className="h-4 w-4" aria-hidden />
      </span>
      <div className="min-w-0 flex-1 pt-0.5">
        <p className="text-[13px] font-semibold leading-snug text-ink">{item.label}</p>
        {item.note ? <p className="mt-1 rounded-lg bg-paper px-2.5 py-1.5 text-[12px] leading-relaxed text-ink-600">{item.note}</p> : null}
        <p className="mt-1 text-[11.5px] text-ink-400">
          {formatDateTime(item.at)} · {item.byName}
          {item.byRole && item.byRole !== 'system' ? ` (${item.byRole})` : ''}
        </p>
      </div>
    </li>
  );
}

function MiniBookingRow({ booking }: { booking: BookingDoc }) {
  return (
    <Link to={`/portal/bookings/${booking.id}`} className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
      <div className="min-w-0">
        <p className="truncate text-[13px] font-semibold text-ink">
          Parking {booking.parkingNumber} <span className="font-normal text-ink-400">· {booking.bookingRef}</span>
        </p>
        <p className="text-[11.5px] text-ink-400">{formatDateTime(booking.submittedAt)}</p>
      </div>
      <BookingStatusPill status={booking.status} />
    </Link>
  );
}

export function DocumentStatusPill({ status }: { status: DocumentDoc['status'] }) {
  const styles =
    status === 'active'
      ? 'border-leaf-200 bg-leaf-50 text-leaf-800'
      : status === 'superseded'
        ? 'border-sun-200 bg-sun-50 text-sun-800'
        : 'border-red-200 bg-red-50 text-red-700';
  return (
    <span className={cn('inline-flex items-center rounded-md border px-2.5 py-1 text-[11px] font-semibold capitalize leading-none', styles)}>
      {status}
    </span>
  );
}

// ConfirmDialog is kept available for potential future destructive confirmation flows.
void ConfirmDialog;
void CalendarClock;
