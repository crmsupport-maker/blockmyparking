import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  CarFront,
  CheckCircle2,
  Clock,
  Info,
  Lock,
  LogOut,
  RefreshCw,
  Send,
  ShieldCheck,
  Timer,
  TriangleAlert,
} from 'lucide-react';
import { ParkingLayout } from '@/components/ParkingLayout';
import { SlotLegend } from '@/components/ParkingSlot';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Dialog';
import { Checkbox } from '@/components/ui/controls';
import { Alert, PageHeader } from '@/components/ui/primitives';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { useCountdown } from '@/hooks/useCountdown';
import { DEFAULT_SETTINGS } from '@/hooks/useAdminData';
import { useBlockSlots } from '@/hooks/useSlots';
import { useMyVehicles } from '@/hooks/useVehicles';
import { usePublicCatalog } from '@/hooks/useCatalog';
import { api } from '@/lib/api';
import { computeEntitlement } from '@/lib/eligibility';
import { SLOT_TYPE_META } from '@/lib/constants';
import { cn, formatCountdown, formatDateTime, getErrorMessage, tsToMillis } from '@/lib/utils';
import { validateRequired } from '@/lib/validation';
import type { SlotDoc } from '@/types';

type Busy = null | 'lock' | 'release' | 'book';

export default function FindParkingPage() {
  const { profile, user } = useAuth();
  const { slots, loading, error } = useBlockSlots(profile?.projectId, profile?.blockId, true);
  const { projects } = usePublicCatalog(true);
  const navigate = useNavigate();
  const toast = useToast();

  const { vehicles } = useMyVehicles(profile?.uid, true);
  const entitlement = useMemo(() => {
    if (!profile) return null;
    const project = projects.find((entry) => entry.id === profile.projectId);
    return computeEntitlement(profile, project?.parkingPolicy ?? null, { registeredVehicles: vehicles.length });
  }, [profile, projects, vehicles.length]);

  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedSnapshot, setSelectedSnapshot] = useState<SlotDoc | null>(null);
  const [holdExpiresAt, setHoldExpiresAt] = useState<number | null>(null);
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [note, setNote] = useState('');
  const [noteError, setNoteError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [lockMessage, setLockMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState<Busy>(null);

  // Keep the modal's slot snapshot live as Firestore updates arrive.
  useEffect(() => {
    if (!selectedId) return;
    const fresh = slots.find((s) => s.id === selectedId);
    if (fresh) setSelectedSnapshot(fresh);
  }, [slots, selectedId]);

  const selected = selectedId ? (slots.find((s) => s.id === selectedId) ?? selectedSnapshot) : null;
  const lockedByMe = Boolean(selected && selected.status === 'locked' && selected.lockedBy === user?.uid);
  const effectiveExpiry = holdExpiresAt ?? (lockedByMe ? tsToMillis(selected?.lockExpiresAt) : null);
  const countdown = useCountdown(effectiveExpiry);
  const holdActive = Boolean(lockedByMe && effectiveExpiry && !countdown.expired);
  const holdExpired = Boolean(lockedByMe && effectiveExpiry && countdown.expired);

  const counts = useMemo(() => {
    const result: Partial<Record<SlotDoc['status'], number>> = {};
    for (const slot of slots) result[slot.status] = (result[slot.status] ?? 0) + 1;
    return result;
  }, [slots]);

  const selectedExpiryMs = effectiveExpiry;

  const closeModal = () => {
    if (busy) return;
    setSelectedId(null);
    setSelectedSnapshot(null);
    setHoldExpiresAt(null);
    setTermsAccepted(false);
    setNote('');
    setNoteError(null);
    setFormError(null);
    setLockMessage(null);
  };

  const openSlot = (slot: SlotDoc) => {
    if (entitlement && !entitlement.canRequestAnother) {
      toast.info('Entitlement reached', entitlement.restrictionReason ?? 'You have reached your maximum parking entitlement.');
      return;
    }
    setSelectedId(slot.id);
    setSelectedSnapshot(slot);
    setHoldExpiresAt(null);
    setTermsAccepted(false);
    setNote('');
    setNoteError(null);
    setFormError(null);
    setLockMessage(null);
  };

  const handleLock = async () => {
    if (!selected) return;
    setBusy('lock');
    setFormError(null);
    try {
      const res = await api.lockSlot({ slotId: selected.id });
      setHoldExpiresAt(res.expiresAt);
      setLockMessage(res.message);
      toast.info('Parking held for you', res.message);
    } catch (err) {
      setFormError(getErrorMessage(err, 'Could not hold this parking space. Please try again.'));
    } finally {
      setBusy(null);
    }
  };

  const handleRelease = async () => {
    if (!selected) return;
    setBusy('release');
    try {
      const res = await api.releaseLock({ slotId: selected.id });
      toast.info(res.released ? 'Hold released' : 'Nothing to release', res.message);
      closeModalAfterBusy();
    } catch (err) {
      setFormError(getErrorMessage(err, 'Could not release the hold. Please try again.'));
      setBusy(null);
    }
  };

  const closeModalAfterBusy = () => {
    setBusy(null);
    setSelectedId(null);
    setSelectedSnapshot(null);
    setHoldExpiresAt(null);
    setTermsAccepted(false);
    setNote('');
    setNoteError(null);
    setFormError(null);
    setLockMessage(null);
  };

  const handleSubmitBooking = async () => {
    if (!selected) return;
    setFormError(null);
    if (!termsAccepted) {
      setFormError('Please read and accept the allotment terms and conditions before submitting.');
      return;
    }
    const noteErr = note.trim() ? validateRequired(note, 'Note', 2, 300) : null;
    if (noteErr) {
      setNoteError(noteErr);
      return;
    }
    setNoteError(null);
    setBusy('book');
    try {
      const res = await api.createBooking({
        slotId: selected.id,
        termsAccepted: true,
        note: note.trim() || undefined,
      });
      toast.success('Request submitted', res.message);
      closeModalAfterBusy();
      navigate(`/portal/bookings/${res.bookingId}`);
    } catch (err) {
      setFormError(getErrorMessage(err, 'Could not submit your request. Please try again.'));
      setBusy(null);
    }
  };

  if (!profile) return null;

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Find parking"
        title="Choose your parking bay"
        description={
          <>
            Live availability for <span className="font-semibold text-ink-600">{profile.projectName} · {profile.blockName}</span>. Tap a green
            bay to hold it for yourself, then submit your request before the hold expires.
          </>
        }
      />

      {entitlement ? (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 rounded-lg border border-navy-200 bg-navy-50 px-4 py-3 text-[12.5px] text-navy-800">
          <span className="font-bold">{entitlement.bhkType ?? 'BHK not set'}</span>
          <span>
            Entitlement: <strong>{entitlement.max ?? '—'}</strong>
            {entitlement.additionalBays > 0 ? <span className="opacity-80"> (incl. +{entitlement.additionalBays} for extra vehicles)</span> : null}
          </span>
          <span>Allocated: <strong>{entitlement.allocated}</strong></span>
          <span>Pending: <strong>{entitlement.pending}</strong></span>
          <span>Registered vehicles: <strong>{entitlement.registeredVehicles}</strong></span>
          <span>Remaining: <strong>{entitlement.remaining ?? '—'}</strong></span>
          {!entitlement.canRequestAnother ? (
            <span className="font-semibold text-red-700">{entitlement.restrictionReason}</span>
          ) : (
            <span className="font-medium text-emerald-800">You can request {entitlement.remaining === null ? 'a bay' : `${entitlement.remaining} more`}.</span>
          )}
        </div>
      ) : null}

      {error ? (
        <Alert tone="error" title="Could not load the parking board">
          {error}
        </Alert>
      ) : null}

      <div className="grid gap-5 xl:grid-cols-[1.6fr_0.8fr]">
        <div className="min-w-0 space-y-5">
          <ParkingLayout
            slots={slots}
            mode="customer"
            currentUserId={user?.uid}
            loading={loading}
            onSelect={openSlot}
            emptyTitle="No parking bays in your block yet"
            emptyDescription="The society office has not added bays to your basement yet. Check back soon or contact your society office."
          />
        </div>

        <aside className="space-y-4">
          <div className="card p-5">
            <h3 className="text-[15px] font-bold text-ink">Status legend</h3>
            <p className="mt-1 text-[12.5px] leading-relaxed text-ink-400">
              The board updates live. Here is what each colour means.
            </p>
            <div className="mt-4 space-y-3">
              {(
                [
                  { status: 'available', desc: 'Open — tap to hold and request', swatch: 'border-leaf-300 bg-leaf-100', dot: 'bg-leaf-500' },
                  { status: 'locked', desc: 'Temporarily held while a resident completes a request', swatch: 'border-sun-300 bg-sun-100', dot: 'bg-sun-500' },
                  { status: 'pending', desc: 'A request for this bay is awaiting a decision', swatch: 'border-sky-ink-300 bg-sky-ink-100', dot: 'bg-sky-ink-500' },
                  { status: 'allocated', desc: 'Allocated to a resident (or marked occupied)', swatch: 'border-rose-300 bg-rose-100', dot: 'bg-rose-500' },
                  { status: 'reserved', desc: 'Reserved by the society', swatch: 'border-slate-300 bg-slate-100', dot: 'bg-slate-400' },
                ] as const
              ).map((item) => (
                <div key={item.status} className="flex items-start gap-3">
                  <span className={cn('mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border-2', item.swatch)}>
                    <span className={cn('h-2 w-2 rounded-full', item.dot)} />
                  </span>
                  <div>
                    <p className="text-[13px] font-semibold capitalize text-ink">{item.status === 'pending' ? 'Pending approval' : item.status}</p>
                    <p className="text-[11.5px] leading-relaxed text-ink-400">{item.desc}</p>
                  </div>
                </div>
              ))}
            </div>
            <div className="mt-4 rounded-md bg-paper px-3.5 py-3 text-[12px] leading-relaxed text-ink-500">
              A red outline around a bay means it is <span className="font-semibold text-ink">yours</span> — your hold, request or allocation.
            </div>
          </div>

          <div className="card p-5">
            <h3 className="flex items-center gap-2 text-[15px] font-bold text-ink">
              <ShieldCheck className="h-4 w-4 text-leaf-600" aria-hidden /> How holds work
            </h3>
            <ol className="mt-3 space-y-3">
              {[
                'Tap an available bay to lock it for yourself. Nobody else can request it while your hold is active.',
                'Review the bay details, accept the allotment terms and submit your request.',
                'The society office reviews the request and approves or rejects it. You are notified at every step.',
                'If you do not submit in time, the hold expires and the bay returns to the available pool automatically.',
              ].map((step, index) => (
                <li key={step} className="flex items-start gap-2.5 text-[12.5px] leading-relaxed text-ink-500">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-ink text-[10.5px] font-bold text-white">
                    {index + 1}
                  </span>
                  {step}
                </li>
              ))}
            </ol>
          </div>

          <div className="card overflow-hidden p-5">
            <h3 className="text-[15px] font-bold text-ink">Your block right now</h3>
            <div className="mt-3 grid grid-cols-2 gap-2">
              {(
                [
                  { label: 'Available', value: counts.available ?? 0, tone: 'bg-leaf-50 text-leaf-800 border-leaf-200' },
                  { label: 'On hold', value: counts.locked ?? 0, tone: 'bg-sun-50 text-sun-800 border-sun-200' },
                  { label: 'Pending', value: (counts.pending ?? 0) + (counts.approved ?? 0), tone: 'bg-sky-ink-50 text-sky-ink-800 border-sky-ink-200' },
                  { label: 'Allocated', value: (counts.allocated ?? 0) + (counts.occupied ?? 0), tone: 'bg-rose-50 text-rose-800 border-rose-200' },
                ] as const
              ).map((stat) => (
                <div key={stat.label} className={cn('rounded-md border px-3 py-2.5', stat.tone)}>
                  <p className="font-display text-[22px] font-extrabold leading-none">{stat.value}</p>
                  <p className="mt-1 text-[11px] font-semibold uppercase tracking-wider">{stat.label}</p>
                </div>
              ))}
            </div>
            {slots.length > 0 ? <SlotLegend variant="staff" counts={counts} className="mt-4" /> : null}
          </div>
        </aside>
      </div>

      {/* Hold / request modal */}
      <Modal
        open={Boolean(selected)}
        onOpenChange={(open) => {
          if (!open) closeModal();
        }}
        title={
          selected
            ? selected.status === 'available' && !lockedByMe
              ? `Hold parking ${selected.parkingNumber}`
              : `Request parking ${selected.parkingNumber}`
            : 'Parking'
        }
        description="Holds are temporary. Submitting the request sends it to the society office for review."
        size="lg"
        footer={
          selected ? (
            <div className="flex w-full flex-col-reverse gap-2 sm:flex-row sm:items-center sm:justify-between">
              <div>
                {lockedByMe ? (
                  <Button variant="ghost" size="sm" onClick={() => void handleRelease()} loading={busy === 'release'} disabled={busy !== null} leftIcon={<LogOut className="h-3.5 w-3.5" />}>
                    Release hold
                  </Button>
                ) : null}
              </div>
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:items-center">
                <Button variant="outline" onClick={closeModal} disabled={busy !== null}>
                  Cancel
                </Button>
                {!lockedByMe && selected.status === 'available' ? (
                  <Button onClick={() => void handleLock()} loading={busy === 'lock'} disabled={busy !== null} leftIcon={<Lock className="h-4 w-4" />}>
                    Hold this bay for me
                  </Button>
                ) : null}
                {lockedByMe && holdActive ? (
                  <Button onClick={() => void handleSubmitBooking()} loading={busy === 'book'} disabled={busy !== null} leftIcon={<Send className="h-4 w-4" />}>
                    Submit booking request
                  </Button>
                ) : null}
                {holdExpired ? (
                  <Button onClick={() => void handleLock()} loading={busy === 'lock'} disabled={busy !== null} leftIcon={<RefreshCw className="h-4 w-4" />}>
                    Re-hold this bay
                  </Button>
                ) : null}
              </div>
            </div>
          ) : null
        }
      >
        {selected ? (
          <div className="space-y-5">
            {/* Slot summary */}
            <div className="rounded-lg border border-ink/8 bg-paper/50 p-4">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <p className="text-[10.5px] font-bold uppercase tracking-[0.16em] text-ink-300">Parking number</p>
                  <p className="mt-1 font-display text-[28px] font-extrabold leading-none tracking-tight text-ink">{selected.parkingNumber}</p>
                  <p className="mt-1.5 font-mono text-[11px] text-ink-400">{selected.parkingId}</p>
                </div>
                <div className="grid grid-cols-2 gap-x-6 gap-y-2 text-[12.5px]">
                  <div>
                    <p className="text-[10.5px] font-bold uppercase tracking-wider text-ink-300">Type</p>
                    <p className="font-semibold text-ink">{SLOT_TYPE_META[selected.slotType]?.label ?? selected.slotType}</p>
                  </div>
                  <div>
                    <p className="text-[10.5px] font-bold uppercase tracking-wider text-ink-300">Zone</p>
                    <p className="font-semibold text-ink">{selected.floorOrZone}</p>
                  </div>
                  <div>
                    <p className="text-[10.5px] font-bold uppercase tracking-wider text-ink-300">Basement</p>
                    <p className="font-semibold text-ink">{profile.blockName}</p>
                  </div>
                  <div>
                    <p className="text-[10.5px] font-bold uppercase tracking-wider text-ink-300">Dimensions</p>
                    <p className="font-semibold text-ink">{selected.dimensions || '—'}</p>
                  </div>
                </div>
              </div>
              {selected.notes ? (
                <p className="mt-3 flex items-start gap-2 border-t border-ink/8 pt-3 text-[12.5px] leading-relaxed text-ink-500">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-ink-400" aria-hidden /> {selected.notes}
                </p>
              ) : null}
            </div>

            {formError ? (
              <Alert tone="error" title="Action not completed">
                {formError}
              </Alert>
            ) : null}

            {/* Step 1: available → hold */}
            {!lockedByMe && selected.status === 'available' ? (
              <div className="space-y-3">
                <div className="flex items-start gap-3 rounded-md border border-leaf-200 bg-leaf-50 p-4 text-[13px] leading-relaxed text-leaf-900">
                  <CheckCircle2 className="mt-0.5 h-4.5 w-4.5 shrink-0 text-leaf-600" aria-hidden />
                  <p>
                    This bay is <span className="font-semibold">available right now</span>. Holding it uses an atomic lock so no one else can
                    request it while you decide. You can release the hold any time before submitting.
                  </p>
                </div>
                <div className="flex items-start gap-3 rounded-md border border-ink/8 bg-white p-4 text-[13px] leading-relaxed text-ink-500">
                  <Timer className="mt-0.5 h-4.5 w-4.5 shrink-0 text-sun-600" aria-hidden />
                  <p>
                    After holding, you will review your details and accept the allotment terms. Your request then goes to the society office for
                    approval.
                  </p>
                </div>
              </div>
            ) : null}

            {/* Not available / someone else took it */}
            {!lockedByMe && selected.status !== 'available' ? (
              <Alert tone="warning" title="This bay is no longer available">
                {selected.status === 'locked'
                  ? 'Another resident is currently holding this bay. If their hold expires, it will return to the board automatically.'
                  : selected.status === 'pending' || selected.status === 'approved'
                    ? 'A booking request for this bay is already awaiting a decision.'
                    : 'This bay has been reserved, allotted or marked unavailable by the society.'}
              </Alert>
            ) : null}

            {/* Step 2: locked by me → submit */}
            {lockedByMe ? (
              <>
                {holdExpired ? (
                  <Alert tone="warning" title="Your hold has expired">
                    The temporary hold on parking {selected.parkingNumber} has expired. Re-hold the bay to continue — if someone else has
                    taken it in the meantime, the board will show its new status.
                  </Alert>
                ) : (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-sun-200 bg-sun-50 px-4 py-3.5">
                    <div className="flex items-center gap-3">
                      <span className="flex h-10 w-10 items-center justify-center rounded-md bg-white text-sun-700 shadow-sm">
                        <Timer className="h-5 w-5" aria-hidden />
                      </span>
                      <div>
                        <p className="text-[13px] font-bold text-sun-900">Your hold is active</p>
                        <p className="text-[12px] text-sun-800">
                          {lockMessage ?? `Expires at ${formatDateTime(selectedExpiryMs)}`}
                        </p>
                      </div>
                    </div>
                    <div className="rounded-md bg-ink px-4 py-2 text-right text-white">
                      <p className="text-[9.5px] font-bold uppercase tracking-[0.14em] text-white/50">Time left</p>
                      <p className="font-mono text-[20px] font-bold leading-tight tabular-nums">{formatCountdown(countdown.remainingMs)}</p>
                    </div>
                  </div>
                )}

                {!holdExpired ? (
                  <div className="space-y-4">
                    <div>
                      <label htmlFor="booking-note" className="field-label">
                        Note for the society office <span className="font-normal text-ink-300">(optional)</span>
                      </label>
                      <textarea
                        id="booking-note"
                        rows={3}
                        value={note}
                        onChange={(e) => {
                          setNote(e.target.value);
                          setNoteError(null);
                        }}
                        maxLength={300}
                        className="field-textarea resize-none"
                        placeholder="Anything the office should know — e.g. vehicle type or accessibility needs."
                        disabled={busy !== null}
                      />
                      <div className="mt-1 flex items-center justify-between text-[11.5px]">
                        <span className={noteError ? 'font-medium text-red-600' : 'text-ink-400'}>
                          {noteError ?? 'Visible to the society office reviewers.'}
                        </span>
                        <span className="text-ink-300">{note.length}/300</span>
                      </div>
                    </div>

                    <div className="rounded-lg border border-ink/8 bg-paper/50 p-4">
                      <p className="text-[12.5px] font-bold text-ink">Allotment terms & conditions</p>
                      <p className="mt-1.5 text-[12.5px] leading-relaxed text-ink-500">{DEFAULT_SETTINGS.general.termsAndConditions}</p>
                      <label className="mt-3.5 flex cursor-pointer items-start gap-2.5 rounded-md bg-white p-3 ring-1 ring-ink/8">
                        <Checkbox
                          checked={termsAccepted}
                          onCheckedChange={(checked) => setTermsAccepted(checked === true)}
                          disabled={busy !== null}
                          aria-label="Accept allotment terms and conditions"
                        />
                        <span className="text-[12.5px] leading-relaxed text-ink-600">
                          I have read and accept the allotment terms. I confirm the details in my profile are accurate and that this request is
                          for my own vehicle.
                        </span>
                      </label>
                    </div>
                  </div>
                ) : null}
              </>
            ) : null}

            {selected.status === 'pending' && selected.pendingUserId === user?.uid ? (
              <Alert tone="info" title="You already have a request for this bay">
                Track its progress from{' '}
                <button type="button" className="font-semibold underline underline-offset-2" onClick={() => navigate('/portal/bookings')}>
                  My requests
                </button>
                .
              </Alert>
            ) : null}

            {selected.status === 'approved' || selected.status === 'allocated' || selected.status === 'occupied' ? (
              <div className="flex items-start gap-3 rounded-md border border-rose-200 bg-rose-50 p-4 text-[13px] leading-relaxed text-rose-900">
                {selected.allocatedTo === user?.uid ? (
                  <>
                    <CarFront className="mt-0.5 h-4.5 w-4.5 shrink-0" aria-hidden />
                    <p>This bay is already allotted to you. Visit “My requests” to view the allocation and download your letter.</p>
                  </>
                ) : (
                  <>
                    <AlertCircle className="mt-0.5 h-4.5 w-4.5 shrink-0" aria-hidden />
                    <p>This bay has been allotted to another resident and cannot be requested.</p>
                  </>
                )}
              </div>
            ) : null}

            {lockMessage && lockedByMe && holdActive ? (
              <p className="flex items-center gap-1.5 text-[11.5px] font-medium text-leaf-700">
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden /> {lockMessage}
              </p>
            ) : null}

            {!lockedByMe && selected.status === 'locked' && selected.lockedBy !== user?.uid ? (
              <p className="flex items-center gap-1.5 text-[12px] text-ink-400">
                <Clock className="h-3.5 w-3.5" aria-hidden /> Locked bays are released automatically when the hold expires.
              </p>
            ) : null}

            {selected.status === 'unavailable' ? (
              <p className="flex items-center gap-1.5 text-[12px] text-ink-400">
                <TriangleAlert className="h-3.5 w-3.5" aria-hidden /> Unavailable bays may be under maintenance or deactivated by the society.
              </p>
            ) : null}
          </div>
        ) : null}
      </Modal>
    </div>
  );
}
