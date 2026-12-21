import { BOOKING_STATUS_META, ROLE_META, SLOT_STATUS_META, SLOT_TYPE_META } from '@/lib/constants';
import { cn } from '@/lib/utils';
import type { BookingStatus, Role, SlotStatus, SlotType } from '@/types';

export function SlotStatusPill({ status, className, short = false }: { status: SlotStatus; className?: string; short?: boolean }) {
  const meta = SLOT_STATUS_META[status];
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-[11.5px] font-semibold leading-none',
        meta.chip,
        className,
      )}
    >
      <span className={cn('h-1.5 w-1.5 rounded-full', meta.dot)} aria-hidden />
      {short ? meta.short : meta.label}
    </span>
  );
}

export function BookingStatusPill({ status, className }: { status: BookingStatus; className?: string }) {
  const meta = BOOKING_STATUS_META[status] ?? BOOKING_STATUS_META.submitted;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-[11.5px] font-semibold leading-none',
        meta.chip,
        className,
      )}
    >
      <span className={cn('h-1.5 w-1.5 rounded-full', meta.dot)} aria-hidden />
      {meta.label}
    </span>
  );
}

export function SlotTypePill({ type, className, short = false }: { type: SlotType; className?: string; short?: boolean }) {
  const meta = SLOT_TYPE_META[type] ?? SLOT_TYPE_META.standard;
  return (
    <span
      className={cn(
        'inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-1 text-[11.5px] font-semibold leading-none',
        meta.chip,
        className,
      )}
    >
      {short ? meta.short : meta.label}
    </span>
  );
}

export function RolePill({ role, className }: { role: Role; className?: string }) {
  const meta = ROLE_META[role];
  return (
    <span
      className={cn(
        'inline-flex items-center whitespace-nowrap rounded-full border px-2.5 py-1 text-[11.5px] font-semibold leading-none',
        meta.chip,
        className,
      )}
    >
      {meta.title}
    </span>
  );
}
