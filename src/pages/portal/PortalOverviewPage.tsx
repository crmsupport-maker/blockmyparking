import { useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Bell,
  CarFront,
  Clock,
  FileText,
  Lock,
  MapPin,
  Search,
  Timer,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { EmptyState, PageHeader, StatCard, PageLoader } from '@/components/ui/primitives';
import { ParkingLayout } from '@/components/ParkingLayout';
import { BookingStatusPill } from '@/components/StatusPills';
import { useAuth } from '@/context/AuthContext';
import { useMyBookings } from '@/hooks/useBookings';
import { useMyDocuments } from '@/hooks/useDocuments';
import { useMyNotifications } from '@/hooks/useNotifications';
import { useBlockSlots } from '@/hooks/useSlots';
import { useMyVehicles } from '@/hooks/useVehicles';
import { usePublicCatalog } from '@/hooks/useCatalog';
import { computeEntitlement } from '@/lib/eligibility';
import { ACTIVE_BOOKING_STATUSES, ALLOCATED_BOOKING_STATUSES } from '@/lib/constants';
import { formatCountdown, formatDateTime, formatRelative, tsToMillis } from '@/lib/utils';
import { useCountdown } from '@/hooks/useCountdown';

export default function PortalOverviewPage() {
  const { profile } = useAuth();
  const navigate = useNavigate();
  const { slots, loading: slotsLoading } = useBlockSlots(profile?.projectId, profile?.blockId, true);
  const { bookings, loading: bookingsLoading } = useMyBookings(profile?.uid, true);
  const { documents } = useMyDocuments(profile?.uid, true);
  const { notifications, unreadCount } = useMyNotifications(profile?.uid, true);
  const { projects } = usePublicCatalog(true);

  const { vehicles } = useMyVehicles(profile?.uid, true);
  const entitlement = useMemo(() => {
    if (!profile) return null;
    const project = projects.find((entry) => entry.id === profile.projectId);
    return computeEntitlement(profile, project?.parkingPolicy ?? null, { registeredVehicles: vehicles.length });
  }, [profile, projects, vehicles.length]);

  const available = useMemo(() => slots.filter((s) => s.status === 'available'), [slots]);
  const myHolds = useMemo(() => slots.filter((s) => s.status === 'locked' && s.lockedBy === profile?.uid), [slots, profile?.uid]);
  const activeBooking = useMemo(
    () => bookings.find((b) => ACTIVE_BOOKING_STATUSES.includes(b.status)) ?? null,
    [bookings],
  );
  const activeAllocation = useMemo(
    () => bookings.find((b) => ALLOCATED_BOOKING_STATUSES.includes(b.status)) ?? null,
    [bookings],
  );
  const activeLetters = useMemo(
    () => documents.filter((d) => d.type === 'allotment_letter' && d.status === 'active'),
    [documents],
  );

  if (!profile) return <PageLoader />;

  const loading = slotsLoading || bookingsLoading;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Resident portal"
        title={`Namaste, ${profile.fullName.split(' ')[0]} 👋`}
        description={
          <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
            <MapPin className="h-3.5 w-3.5 text-brand-600" aria-hidden />
            {profile.projectName} · {profile.blockName} · Flat {profile.flatNumber}
          </span>
        }
        actions={
          <>
            <Button variant="outline" onClick={() => navigate('/portal/bookings')} leftIcon={<Clock className="h-4 w-4" />}>
              My requests
            </Button>
            <Button onClick={() => navigate('/portal/find')} leftIcon={<Search className="h-4 w-4" />}>
              Find parking
            </Button>
          </>
        }
      />

      {entitlement ? (
        <div data-tour="entitlement" className="grid gap-2 rounded-lg border border-navy-200 bg-navy-50 p-4 text-[12.5px] text-navy-800 sm:grid-cols-2 lg:grid-cols-5">
          <div>
            <p className="text-[10.5px] font-bold uppercase tracking-wider text-navy-500">Apartment</p>
            <p className="font-bold">{entitlement.bhkType ?? 'Not set'}</p>
          </div>
          <div>
            <p className="text-[10.5px] font-bold uppercase tracking-wider text-navy-500">Maximum entitlement</p>
            <p className="font-bold">{entitlement.max ?? '—'}</p>
          </div>
          <div>
            <p className="text-[10.5px] font-bold uppercase tracking-wider text-navy-500">Allocated</p>
            <p className="font-bold">{entitlement.allocated}</p>
          </div>
          <div>
            <p className="text-[10.5px] font-bold uppercase tracking-wider text-navy-500">Pending</p>
            <p className="font-bold">{entitlement.pending}</p>
          </div>
          <div>
            <p className="text-[10.5px] font-bold uppercase tracking-wider text-navy-500">Remaining</p>
            <p className="font-bold">{entitlement.remaining ?? '—'}</p>
          </div>
          <div>
            <p className="text-[10.5px] font-bold uppercase tracking-wider text-navy-500">Vehicles</p>
            <p className="font-bold">
              {entitlement.registeredVehicles}
              {entitlement.additionalBays > 0 ? <span className="font-medium text-navy-600"> (+{entitlement.additionalBays} bay)</span> : null}
            </p>
          </div>
        </div>
      ) : null}

      {activeBooking ? (
        <div className="relative overflow-hidden rounded-lg bg-ink p-6 text-white sm:p-7">
          <div className="pointer-events-none absolute -right-20 -top-24 h-64 w-64 rounded-full bg-brand-600/30 blur-3xl" aria-hidden />
          <div className="relative flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0">
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-sun-200">Your active request</p>
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <h2 className="font-display text-[24px] font-extrabold tracking-tight text-white">
                  Parking {activeBooking.parkingNumber}
                </h2>
                <BookingStatusPill status={activeBooking.status} />
              </div>
              <p className="mt-1.5 text-[13.5px] text-white/60">
                {activeBooking.bookingRef} · {activeBooking.basementName}, {activeBooking.blockName} · submitted{' '}
                {formatDateTime(activeBooking.submittedAt)}
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-2.5">
              <Button variant="primary" onClick={() => navigate(`/portal/bookings/${activeBooking.id}`)} rightIcon={<ArrowRight className="h-4 w-4" />}>
                Track request
              </Button>
            </div>
          </div>
          <div className="relative mt-5 grid gap-2.5 sm:grid-cols-4">
            {[
              { key: 'submitted', label: 'Submitted' },
              { key: 'pending_review', label: 'Under review' },
              { key: 'approved', label: 'Approved' },
              { key: 'allocated', label: 'Allocated' },
            ].map((step, index) => {
              const order = ['submitted', 'pending_review', 'approved', 'allocated'];
              const currentIndex = order.indexOf(activeBooking.status);
              const done = index <= currentIndex;
              return (
                <div
                  key={step.key}
                  className={
                    done
                      ? 'rounded-md border border-white/15 bg-white/[0.09] px-3.5 py-2.5 text-[12.5px] font-semibold text-white'
                      : 'rounded-md border border-white/8 bg-white/[0.03] px-3.5 py-2.5 text-[12.5px] font-medium text-white/35'
                  }
                >
                  <span className="mr-1.5 font-mono text-[10.5px] opacity-60">0{index + 1}</span>
                  {step.label}
                </div>
              );
            })}
          </div>
        </div>
      ) : activeAllocation ? (
        <div className="relative overflow-hidden rounded-lg border border-leaf-200 bg-leaf-50 p-6 sm:p-7">
          <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-leaf-700">Parking allotted to you</p>
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <h2 className="font-display text-[24px] font-extrabold tracking-tight text-ink">
                  Parking {activeAllocation.parkingNumber}
                </h2>
                <BookingStatusPill status={activeAllocation.status} />
              </div>
              <p className="mt-1.5 text-[13.5px] text-ink-500">
                {activeAllocation.projectName} · {activeAllocation.blockName} · {activeAllocation.basementName}
                {activeAllocation.allocationRef ? ` · ${activeAllocation.allocationRef}` : ''}
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap gap-2">
              <Button variant="outline" onClick={() => navigate(`/portal/bookings/${activeAllocation.id}`)}>
                View details
              </Button>
              <Button onClick={() => navigate('/portal/documents')} leftIcon={<FileText className="h-4 w-4" />}>
                My documents
              </Button>
            </div>
          </div>
        </div>
      ) : myHolds.length > 0 ? (
        <HoldSpotlight slot={myHolds[0]} onContinue={() => navigate('/portal/find')} />
      ) : null}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="Available now"
          value={available.length}
          hint={`of ${slots.length} bays in ${profile.blockName}`}
          icon={<CarFront />}
          tone="leaf"
          loading={loading}
        />
        <StatCard
          label="Your holds"
          value={myHolds.length}
          hint="Temporary holds waiting for your request"
          icon={<Lock />}
          tone="sun"
          loading={loading}
        />
        <StatCard
          label="Active requests"
          value={bookings.filter((b) => ACTIVE_BOOKING_STATUSES.includes(b.status)).length}
          hint="Awaiting a decision from the society office"
          icon={<Clock />}
          tone="sky"
          loading={bookingsLoading}
        />
        <StatCard
          label="Active letters"
          value={activeLetters.length}
          hint="Allotment letters ready to download"
          icon={<FileText />}
          tone="brand"
          loading={loading}
        />
      </div>

      <div className="grid gap-5 xl:grid-cols-[1.45fr_0.85fr]">
        {/* Live layout snapshot */}
        <section className="min-w-0">
          <div className="mb-3 flex items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-[19px] font-bold tracking-tight text-ink">Parking at a glance</h2>
              <p className="text-[13px] text-ink-400">Live status from your block. Tap “Find parking” to hold a bay.</p>
            </div>
            <Link to="/portal/find" className="inline-flex shrink-0 items-center gap-1 text-[13px] font-bold text-brand-700 hover:underline">
              Full board <ArrowRight className="h-3.5 w-3.5" aria-hidden />
            </Link>
          </div>
          <ParkingLayout
            slots={slots}
            mode="customer"
            currentUserId={profile.uid}
            loading={slotsLoading}
            filterable={false}
            emptyTitle="No bays added to your block yet"
            emptyDescription="Once the society office adds parking slots to your basement, they will show up here live."
          />
        </section>

        {/* Side rail */}
        <div className="space-y-5">
          <section className="card p-5">
            <div className="flex items-center justify-between">
              <h3 className="text-[15px] font-bold text-ink">Quick actions</h3>
            </div>
            <div className="mt-3.5 space-y-2">
              {[
                { label: 'Find & request a parking bay', desc: 'See live availability in your block', to: '/portal/find', icon: Search },
                { label: 'Track my requests', desc: `${bookings.length} total request${bookings.length === 1 ? '' : 's'}`, to: '/portal/bookings', icon: Clock },
                { label: 'Documents & allotment letters', desc: `${documents.length} document${documents.length === 1 ? '' : 's'}`, to: '/portal/documents', icon: FileText },
              ].map((item) => (
                <Link
                  key={item.to}
                  to={item.to}
                  className="group flex items-center gap-3 rounded-md border border-ink/8 bg-paper/40 px-3.5 py-3 transition hover:border-ink/20 hover:bg-white"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-white text-ink shadow-sm ring-1 ring-ink/8 transition group-hover:bg-ink group-hover:text-white">
                    <item.icon className="h-4 w-4" aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13px] font-semibold text-ink">{item.label}</span>
                    <span className="block truncate text-[11.5px] text-ink-400">{item.desc}</span>
                  </span>
                  <ArrowRight className="h-4 w-4 shrink-0 text-ink-300 transition group-hover:translate-x-0.5 group-hover:text-ink" aria-hidden />
                </Link>
              ))}
            </div>
          </section>

          <section className="card p-5">
            <div className="flex items-center justify-between">
              <h3 className="inline-flex items-center gap-2 text-[15px] font-bold text-ink">
                <Bell className="h-4 w-4 text-brand-600" aria-hidden /> Recent updates
              </h3>
              {unreadCount > 0 ? (
                <span className="rounded-md bg-brand-50 px-2 py-0.5 text-[11px] font-bold text-brand-700">{unreadCount} unread</span>
              ) : null}
            </div>
            {notifications.length === 0 ? (
              <div className="mt-4">
                <EmptyState title="Nothing yet" description="Updates about your requests, holds and documents will appear here." className="py-8" />
              </div>
            ) : (
              <ul className="mt-3 divide-y divide-ink/6">
                {notifications.slice(0, 4).map((n) => (
                  <li key={n.id} className="flex items-start gap-2.5 py-3 first:pt-0 last:pb-0">
                    <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-sm ${n.read ? 'bg-ink/15' : 'bg-brand-600'}`} aria-hidden />
                    <div className="min-w-0 flex-1">
                      <p className={`text-[13px] leading-snug ${n.read ? 'font-medium text-ink-500' : 'font-semibold text-ink'}`}>{n.title}</p>
                      <p className="mt-0.5 line-clamp-2 text-[12px] leading-relaxed text-ink-400">{n.message}</p>
                      <p className="mt-1 text-[11px] font-medium text-ink-300">{formatRelative(n.createdAt)}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <Link to="/portal/notifications" className="mt-3.5 inline-flex items-center gap-1 text-[12.5px] font-bold text-brand-700 hover:underline">
              View all notifications <ArrowRight className="h-3.5 w-3.5" aria-hidden />
            </Link>
          </section>
        </div>
      </div>
    </div>
  );
}

function HoldSpotlight({ slot, onContinue }: { slot: { id: string; parkingNumber: string; lockExpiresAt: unknown; basementId: string }; onContinue: () => void }) {
  const expiresAt = tsToMillis(slot.lockExpiresAt);
  const countdown = useCountdown(expiresAt);
  return (
    <div className="flex flex-col gap-4 rounded-lg border border-sun-200 bg-sun-50 p-6 sm:flex-row sm:items-center sm:justify-between sm:p-7">
      <div className="flex items-start gap-4">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-lg bg-white text-sun-700 shadow-sm">
          <Timer className="h-6 w-6" aria-hidden />
        </span>
        <div>
          <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-sun-700">Temporary hold active</p>
          <h2 className="mt-1 font-display text-[22px] font-extrabold tracking-tight text-ink">
            Parking {slot.parkingNumber} is held for you
          </h2>
          <p className="mt-1 text-[13.5px] text-ink-500">
            {countdown.expired ? 'Your hold has expired — select the bay again to continue.' : `Complete your request within ${formatCountdown(countdown.remainingMs)} or the bay will be released automatically.`}
          </p>
        </div>
      </div>
      <Button variant={countdown.expired ? 'outline' : 'primary'} onClick={onContinue} rightIcon={<ArrowRight className="h-4 w-4" />}>
        {countdown.expired ? 'Select again' : 'Complete my request'}
      </Button>
    </div>
  );
}
