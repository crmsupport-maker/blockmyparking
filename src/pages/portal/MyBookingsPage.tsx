import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, CalendarClock, CarFront, CheckCircle2, ClipboardList, Clock, FileText, MapPin, Search, XCircle } from 'lucide-react';
import { EmptyState, ListSkeleton, PageHeader } from '@/components/ui/primitives';
import { BookingStatusPill } from '@/components/StatusPills';
import { QueueStatusChip } from '@/components/features/QueueStatusCard';
import { Button } from '@/components/ui/Button';
import { useAuth } from '@/context/AuthContext';
import { useI18n } from '@/context/LanguageContext';
import { useMyDocuments } from '@/hooks/useDocuments';
import { useMyBookings } from '@/hooks/useBookings';
import { ACTIVE_BOOKING_STATUSES, SLOT_TYPE_META } from '@/lib/constants';
import { cn, formatDate, formatDateTime } from '@/lib/utils';
import type { BookingDoc } from '@/types';

type Filter = 'all' | 'active' | 'allocated' | 'closed';

const ALLOCATED = ['approved', 'allocated', 'occupied'];
const CLOSED = ['rejected', 'expired', 'cancelled'];

export default function MyBookingsPage() {
  const { profile } = useAuth();
  const { t } = useI18n();
  const { bookings, loading, error } = useMyBookings(profile?.uid, true);
  const { documents } = useMyDocuments(profile?.uid, true);
  const [filter, setFilter] = useState<Filter>('all');
  const [search, setSearch] = useState('');
  const navigate = useNavigate();

  const counts = useMemo(
    () => ({
      all: bookings.length,
      active: bookings.filter((b) => ACTIVE_BOOKING_STATUSES.includes(b.status)).length,
      allocated: bookings.filter((b) => ALLOCATED.includes(b.status)).length,
      closed: bookings.filter((b) => CLOSED.includes(b.status)).length,
    }),
    [bookings],
  );

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return bookings.filter((b) => {
      if (filter === 'active' && !ACTIVE_BOOKING_STATUSES.includes(b.status)) return false;
      if (filter === 'allocated' && !ALLOCATED.includes(b.status)) return false;
      if (filter === 'closed' && !CLOSED.includes(b.status)) return false;
      if (needle) {
        const hay = `${b.bookingRef} ${b.parkingNumber} ${b.basementName} ${b.projectName} ${b.blockName}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      return true;
    });
  }, [bookings, filter, search]);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="My parking"
        title="My booking requests"
        description="Every parking request you have submitted, with live status and allocation references."
        actions={
          <Button onClick={() => navigate('/portal/find')} leftIcon={<Search className="h-4 w-4" />}>
            Find parking
          </Button>
        }
      />

      {error ? (
        <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">Could not load requests: {error}</div>
      ) : null}

      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="no-scrollbar flex w-full items-center gap-1 overflow-x-auto rounded-md bg-ink/[0.05] p-1 lg:w-auto">
          {(
            [
              { key: 'all', label: t('bookings.all') },
              { key: 'active', label: t('bookings.awaitingDecision') },
              { key: 'allocated', label: t('bookings.allocated') },
              { key: 'closed', label: t('bookings.closed') },
            ] as { key: Filter; label: string }[]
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
        <div className="relative w-full lg:w-[290px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-300" aria-hidden />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search ref or parking number…"
            aria-label="Search requests"
            className="h-10 w-full rounded-md border border-ink/10 bg-white pl-9 pr-3 text-[13px] text-ink placeholder:text-ink-300 focus:border-brand-500 focus:outline-none focus:ring-4 focus:ring-brand-500/10"
          />
        </div>
      </div>

      {loading ? (
        <ListSkeleton rows={4} />
      ) : visible.length === 0 ? (
        <EmptyState
          icon={<ClipboardList className="h-5.5 w-5.5" />}
          title={bookings.length === 0 ? 'No parking requests yet' : 'No requests match this view'}
          description={
            bookings.length === 0
              ? 'Explore the live parking board in your block, hold an available bay and submit your first request.'
              : 'Try another filter or clear your search.'
          }
          action={
            bookings.length === 0 ? (
              <Button onClick={() => navigate('/portal/find')} leftIcon={<CarFront className="h-4 w-4" />}>
                Explore parking
              </Button>
            ) : (
              <Button
                variant="outline"
                onClick={() => {
                  setFilter('all');
                  setSearch('');
                }}
              >
                Clear filters
              </Button>
            )
          }
        />
      ) : (
        <div className="space-y-3">
          {visible.map((booking) => (
            <BookingCard
              key={booking.id}
              booking={booking}
              hasLetter={documents.some((d) => d.type === 'allotment_letter' && d.bookingId === booking.id && d.status === 'active')}
            />
          ))}
        </div>
      )}
    </div>
  );
}

function BookingCard({ booking, hasLetter }: { booking: BookingDoc; hasLetter: boolean }) {
  const isActive = ACTIVE_BOOKING_STATUSES.includes(booking.status);
  const isAllocated = ALLOCATED.includes(booking.status);
  return (
    <Link
      to={`/portal/bookings/${booking.id}`}
      className="card group block p-5 transition hover:-translate-y-0.5 hover:border-ink/15 hover:shadow-pop"
    >
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-4">
          <div
            className={cn(
              'flex h-12 w-12 shrink-0 items-center justify-center rounded-lg',
              isAllocated ? 'bg-leaf-50 text-leaf-700' : isActive ? 'bg-sky-ink-50 text-sky-ink-700' : 'bg-paper text-ink-400',
            )}
          >
            {isAllocated ? <CheckCircle2 className="h-5.5 w-5.5" aria-hidden /> : isActive ? <Clock className="h-5.5 w-5.5" aria-hidden /> : <XCircle className="h-5.5 w-5.5" aria-hidden />}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <p className="font-display text-[19px] font-extrabold leading-none tracking-tight text-ink">
                Parking {booking.parkingNumber}
              </p>
              <BookingStatusPill status={booking.status} />
              {hasLetter ? (
                <span className="inline-flex items-center gap-1 rounded-md border border-brand-200 bg-brand-50 px-2.5 py-1 text-[11px] font-semibold leading-none text-brand-700">
                  <FileText className="h-3 w-3" aria-hidden /> Letter ready
                </span>
              ) : null}
              {isActive ? <QueueStatusChip bookingId={booking.id} /> : null}
            </div>
            <p className="mt-1.5 text-[13px] font-medium text-ink-500">
              <span className="font-mono text-[12px] text-ink-400">{booking.bookingRef}</span> · {SLOT_TYPE_META[booking.slotType]?.label ?? booking.slotType}
            </p>
            <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12.5px] text-ink-400">
              <MapPin className="h-3.5 w-3.5" aria-hidden />
              {booking.projectName} · {booking.blockName} · {booking.basementName}
              {booking.floorOrZone ? ` · ${booking.floorOrZone}` : ''}
            </p>
          </div>
        </div>
        <div className="flex items-center justify-between gap-3 sm:flex-col sm:items-end sm:justify-between">
          <div className="text-left sm:text-right">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-300">Submitted</p>
            <p className="text-[12.5px] font-medium text-ink-600">{formatDateTime(booking.submittedAt)}</p>
            {booking.expiresAt && isActive ? (
              <p className="mt-1 inline-flex items-center gap-1 text-[11.5px] font-medium text-sun-700">
                <CalendarClock className="h-3 w-3" aria-hidden /> Decision expected by {formatDate(booking.expiresAt)}
              </p>
            ) : null}
            {booking.allocationRef && isAllocated ? (
              <p className="mt-1 font-mono text-[11.5px] font-semibold text-leaf-700">{booking.allocationRef}</p>
            ) : null}
          </div>
          <span className="inline-flex items-center gap-1 text-[12.5px] font-bold text-brand-700 sm:opacity-0 sm:transition sm:group-hover:opacity-100">
            Details <ArrowRight className="h-3.5 w-3.5" aria-hidden />
          </span>
        </div>
      </div>
    </Link>
  );
}
